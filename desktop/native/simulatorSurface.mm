// Reads the surfaces a booted simulator draws its displays on, through the private frameworks of the selected Xcode.
#import <Foundation/Foundation.h>
#import <IOSurface/IOSurface.h>
#import <objc/message.h>
#include <dlfcn.h>
#include <node_api.h>

@interface Listener : NSObject
@property(nonatomic) NSMutableArray *displays;
@property(nonatomic) NSMutableArray<NSUUID *> *callbacks;
@property(nonatomic) napi_threadsafe_function onFrame;
@end
@implementation Listener
@end

static NSMutableDictionary<NSString *, Listener *> *listeners;

static id send(id target, const char *selector) { return ((id(*)(id, SEL))objc_msgSend)(target, sel_registerName(selector)); }

static NSString *text(napi_env env, napi_value value) {
  size_t length = 0;
  napi_get_value_string_utf8(env, value, nullptr, 0, &length);
  NSMutableData *data = [NSMutableData dataWithLength:length + 1];
  napi_get_value_string_utf8(env, value, (char *)data.mutableBytes, length + 1, &length);
  return @((const char *)data.bytes);
}

static void callFrame(napi_env env, napi_value callback, void *, void *) {
  if (!env) return;
  napi_value undefined;
  napi_get_undefined(env, &undefined);
  napi_call_function(env, undefined, callback, 0, nullptr, nullptr);
}

static NSArray *displaysOf(NSString *udid, NSString *developerDir) {
  dlopen("/Library/Developer/PrivateFrameworks/CoreSimulator.framework/CoreSimulator", RTLD_NOW);
  // Xcode 27 moved SimulatorKit out of the developer folder.
  dlopen([developerDir stringByAppendingPathComponent:@"../SharedFrameworks/SimulatorKit.framework/SimulatorKit"].UTF8String, RTLD_NOW);
  dlopen([developerDir stringByAppendingPathComponent:@"Library/PrivateFrameworks/SimulatorKit.framework/SimulatorKit"].UTF8String, RTLD_NOW);
  id context = ((id(*)(id, SEL, id, id *))objc_msgSend)(NSClassFromString(@"SimServiceContext"), sel_registerName("sharedServiceContextForDeveloperDir:error:"), developerDir, nil);
  id devices = ((id(*)(id, SEL, id *))objc_msgSend)(context, sel_registerName("defaultDeviceSetWithError:"), nil);
  NSMutableArray *displays = [NSMutableArray new];
  for (id device in [devices valueForKey:@"devices"]) {
    if (![[[device valueForKey:@"UDID"] UUIDString] isEqualToString:udid] || ![[device valueForKey:@"stateString"] isEqual:@"Booted"]) continue;
    id io = send(device, "io");
    if (!io) continue;
    ((void (*)(id, SEL))objc_msgSend)(io, sel_registerName("updateIOPorts"));
    for (id port in [io valueForKey:@"deviceIOPorts"]) {
      if (![port respondsToSelector:sel_registerName("portIdentifier")] || ![port respondsToSelector:sel_registerName("descriptor")]) continue;
      if (![[send(port, "portIdentifier") description] isEqualToString:@"com.apple.framebuffer.display"]) continue;
      id display = send(port, "descriptor");
      if ([display respondsToSelector:sel_registerName("framebufferSurface")]) [displays addObject:display];
    }
  }
  return displays;
}

static void stopListening(NSString *udid) {
  Listener *listener = listeners[udid];
  if (!listener) return;
  [listeners removeObjectForKey:udid];
  SEL unregister = sel_registerName("unregisterScreenCallbacksWithUUID:");
  [listener.displays enumerateObjectsUsingBlock:^(id display, NSUInteger index, BOOL *) {
    @try {
      if ([display respondsToSelector:unregister]) ((void (*)(id, SEL, id))objc_msgSend)(display, unregister, listener.callbacks[index]);
    } @catch (NSException *error) {
      NSLog(@"[simulator] unregister: %@", error);
    }
  }];
  napi_release_threadsafe_function(listener.onFrame, napi_tsfn_abort);
}

/** start(udid, developerDir, onFrame): the number of displays it listens to. */
static napi_value start(napi_env env, napi_callback_info info) {
  size_t count = 3;
  napi_value arguments[3], result, name;
  napi_get_cb_info(env, info, &count, arguments, nullptr, nullptr);
  NSString *udid = text(env, arguments[0]);
  stopListening(udid);
  Listener *listener = [Listener new];
  listener.displays = [NSMutableArray new];
  listener.callbacks = [NSMutableArray new];
  @try {
    NSArray *displays = displaysOf(udid, text(env, arguments[1]));
    if (displays.count > 0) {
      napi_threadsafe_function onFrame;
      napi_create_string_utf8(env, "simulator frame", NAPI_AUTO_LENGTH, &name);
      // One waiting call is enough: it reads the newest picture.
      napi_create_threadsafe_function(env, arguments[2], nullptr, name, 1, 1, nullptr, nullptr, nullptr, callFrame, &onFrame);
      napi_unref_threadsafe_function(env, onFrame);
      listener.onFrame = onFrame;
      listeners[udid] = listener;
      dispatch_queue_t queue = dispatch_queue_create("sia.simulator-surface", DISPATCH_QUEUE_SERIAL);
      __weak Listener *weak = listener;
      void (^changed)(void) = ^{
        Listener *current = weak;
        if (current) napi_call_threadsafe_function(current.onFrame, nullptr, napi_tsfn_nonblocking);
      };
      void (^ignored)(void) = ^{};
      for (id display in displays) {
        NSUUID *uuid = [NSUUID UUID];
        ((void (*)(id, SEL, id, id, id, id, id))objc_msgSend)(display, sel_registerName("registerScreenCallbacksWithUUID:callbackQueue:frameCallback:surfacesChangedCallback:propertiesChangedCallback:"), uuid, queue, changed, changed, ignored);
        [listener.displays addObject:display];
        [listener.callbacks addObject:uuid];
      }
    }
  } @catch (NSException *error) {
    NSLog(@"[simulator] displays: %@", error);
    stopListening(udid);
    [listener.displays removeAllObjects];
  }
  napi_create_uint32(env, (uint32_t)listener.displays.count, &result);
  return result;
}

static napi_value stop(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value argument;
  napi_get_cb_info(env, info, &count, &argument, nullptr, nullptr);
  stopListening(text(env, argument));
  return nullptr;
}

/** surfaces(udid): each display's surface now. Every handle must be given back with release(). */
static napi_value surfaces(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value argument, list;
  napi_get_cb_info(env, info, &count, &argument, nullptr, nullptr);
  napi_create_array(env, &list);
  uint32_t length = 0;
  for (id display in listeners[text(env, argument)].displays) {
    id owner = nil;
    @try {
      owner = send(display, "framebufferSurface");
    } @catch (NSException *error) {
      NSLog(@"[simulator] surface: %@", error);
    }
    IOSurfaceRef surface = (__bridge IOSurfaceRef)owner;
    if (!surface || IOSurfaceGetPixelFormat(surface) != 'BGRA' || IOSurfaceGetWidth(surface) == 0) continue;
    CFRetain(surface);
    napi_value entry, handle, value;
    napi_create_object(env, &entry);
    napi_create_buffer_copy(env, sizeof surface, &surface, nullptr, &handle);
    napi_set_named_property(env, entry, "handle", handle);
    const char *names[] = {"width", "height", "id", "seed"};
    uint32_t values[] = {(uint32_t)IOSurfaceGetWidth(surface), (uint32_t)IOSurfaceGetHeight(surface), IOSurfaceGetID(surface), IOSurfaceGetSeed(surface)};
    for (int index = 0; index < 4; index++) {
      napi_create_uint32(env, values[index], &value);
      napi_set_named_property(env, entry, names[index], value);
    }
    napi_set_element(env, list, length++, entry);
  }
  return list;
}

static napi_value release(napi_env env, napi_callback_info info) {
  size_t count = 1, length = 0;
  napi_value argument;
  void *data = nullptr;
  napi_get_cb_info(env, info, &count, &argument, nullptr, nullptr);
  if (napi_get_buffer_info(env, argument, &data, &length) == napi_ok && length == sizeof(IOSurfaceRef)) CFRelease(*(IOSurfaceRef *)data);
  return nullptr;
}

static napi_value init(napi_env env, napi_value exports) {
  listeners = [NSMutableDictionary new];
  napi_property_descriptor properties[] = {
      {"start", nullptr, start, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
      {"stop", nullptr, stop, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
      {"surfaces", nullptr, surfaces, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
      {"release", nullptr, release, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
  };
  napi_define_properties(env, exports, 4, properties);
  return exports;
}
NAPI_MODULE(simulatorSurface, init)
