import { test, expect } from "@playwright/test";

test("built-in music is written in a worker and plays; your own file stays on the device", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?view=music");
  const panel = page.locator(".ambience-panel");
  await panel.getByRole("button", { name: /Late Library/ }).click();
  await expect(panel.getByText("Late Library is playing.")).toBeVisible({ timeout: 20_000 });
  await panel.getByLabel("Fireplace", { exact: true }).check();

  // A one-second silent WAV is enough to prove the round trip through browser storage.
  const wav = Buffer.alloc(44 + 16000);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + 16000, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(16000, 40);
  const requests: string[] = [];
  page.on("request", (r) => r.method() !== "GET" && requests.push(r.url()));
  await panel
    .getByLabel("Add your own audio")
    .setInputFiles({ name: "my song.wav", mimeType: "audio/wav", buffer: wav });
  await expect(panel.getByRole("heading", { name: "my song" })).toBeVisible();
  await expect(panel.getByText("Your audio is playing.")).toBeVisible();
  expect(requests).toEqual([]);
  await page.reload();
  await expect(panel.getByRole("heading", { name: "my song" })).toBeVisible();
  await expect(panel.getByLabel("Fireplace", { exact: true })).toBeChecked();
  await panel.getByRole("button", { name: "Remove my song" }).click();
  await expect(panel.getByRole("heading", { name: "Wind over the Reading Terrace" })).toBeVisible();
  expect(errors).toEqual([]);
});
