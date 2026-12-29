# scrcpy server

`scrcpy-server` is the server of scrcpy 5.0.1, copied from https://github.com/Genymobile/scrcpy/releases/tag/v5.0.1 (`scrcpy-server-v5.0.1`, SHA-256 `764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536`), Apache License 2.0, by Genymobile and Romain Vimont.
The app server puts it on an Android emulator to show its screen on the canvas: `src/server/simulator/launchScrcpy.ts`.
To update, replace the file, then `SCRCPY_VERSION` in `src/server/simulator/scrcpyProtocol.ts`: the server refuses any other version. Check the messages and the stream against the new version's source, for they change between versions.
