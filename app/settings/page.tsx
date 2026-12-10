import type { Metadata } from "next";
import { SettingsWindow } from "@/client/views/settings";

export const metadata: Metadata = { title: "설정 · Agent Control" };

export default function SettingsPage() {
  return <SettingsWindow />;
}
