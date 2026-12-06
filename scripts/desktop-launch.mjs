import { _electron as electron } from "@playwright/test";

export function launchOptions(
  profile,
  environment = process.env,
  platform = process.platform,
) {
  const env = { ...environment };
  delete env.ELECTRON_RUN_AS_NODE;
  return {
    executablePath: env.QUIL_EXECUTABLE,
    args: [
      ...(env.QUIL_EXECUTABLE ? [] : ["."]),
      `--user-data-dir=${profile}`,
      ...(env.CI && platform === "linux" ? ["--no-sandbox"] : []),
    ],
    env,
  };
}

export function launchDesktop(profile) {
  return electron.launch(launchOptions(profile));
}
