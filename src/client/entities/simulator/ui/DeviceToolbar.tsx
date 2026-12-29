import { useState } from "react";
import type { ScreenShape, SimulatorRecording } from "@/common/simulator/types";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { Toolbar, ToolButton } from "@/client/shared/ui/ToolButton";
import { foldSimulator, pressButton, startRecording, stopRecording, turnDevice } from "../api/simulators";
import { RecordingTime } from "./RecordingTime";

const FOLDS = [
  { degrees: 0, label: "접기", icon: ACTION_ICONS.foldedDevice },
  { degrees: 130, label: "반쯤 접기", icon: ACTION_ICONS.halfFoldedDevice },
  { degrees: 180, label: "펼치기", icon: ACTION_ICONS.openDevice },
];
const nearestFold = (hinge: number) => FOLDS.toSorted((a, b) => Math.abs(a.degrees - hinge) - Math.abs(b.degrees - hinge))[0]?.degrees;

interface DeviceToolbarProps {
  udid: string;
  shape: ScreenShape | null;
  /** Tools only this kind of device has: before the home button, and before the power button. */
  first?: React.ReactNode;
  more?: React.ReactNode;
  powerLabel: string;
  /** Shows how the work went. */
  run: (work: Promise<void>) => void;
  /** The same for a fold or a turn, which the screen follows more closely. */
  move: (work: Promise<void>) => void;
  onScreenshot: () => void;
  onFreeze: () => void;
  onRecorded: (recording: SimulatorRecording) => void;
  onPowerOff: () => Promise<void>;
}

/** The tools under a live device's screen. */
export function DeviceToolbar({ udid, shape, first, more, powerLabel, run, move, onScreenshot, onFreeze, onRecorded, onPowerOff }: DeviceToolbarProps) {
  const [savingRecording, setSavingRecording] = useState(false);
  const recordingSince = shape?.recordingSince;
  const hinge = shape?.hinge;
  const finishRecording = async () => {
    setSavingRecording(true);
    try {
      onRecorded(await stopRecording(udid));
    } finally {
      setSavingRecording(false);
    }
  };
  return (
    <div className="relative z-10 flex shrink-0 flex-wrap justify-center gap-1.5">
      <Toolbar>
        {first}
        <ToolButton label="홈 화면" icon={ACTION_ICONS.home} onClick={() => run(pressButton(udid, { key: "home" }))} />
        <ToolButton label="앱 전환" icon={ACTION_ICONS.appSwitcher} onClick={() => run(pressButton(udid, { key: "app_switcher" }))} />
        <ToolButton label="화면 캡처" icon={ACTION_ICONS.screenshot} onClick={onScreenshot} />
        {recordingSince === undefined ? (
          <ToolButton label="녹화" icon={ACTION_ICONS.record} disabled={savingRecording} onClick={() => run(startRecording(udid))} />
        ) : (
          <>
            <ToolButton label="녹화 끝내기" icon={ACTION_ICONS.stopRecording} disabled={savingRecording} onClick={() => run(finishRecording())} />
            <RecordingTime since={recordingSince} />
          </>
        )}
        <ToolButton label="화면 멈추고 코멘트 달기" icon={ACTION_ICONS.freezeToComment} onClick={onFreeze} />
      </Toolbar>
      <Toolbar>
        <ToolButton label="돌리기" icon={ACTION_ICONS.turnDevice} onClick={() => move(turnDevice(udid))} />
        {hinge !== undefined &&
          FOLDS.map(({ degrees, label, icon }) => <ToolButton key={degrees} label={label} icon={icon} pressed={nearestFold(hinge) === degrees} onClick={() => move(foldSimulator(udid, degrees))} />)}
        {more}
        <ToolButton label={powerLabel} icon={ACTION_ICONS.power} disabled={recordingSince !== undefined || savingRecording} onClick={() => run(onPowerOff())} />
      </Toolbar>
    </div>
  );
}
