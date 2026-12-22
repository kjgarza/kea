import type { Metadata } from "next";
import { APP_NAME } from "@/config/app";
import { HistoryScreen } from "@/components/history/history-screen";

export const metadata: Metadata = {
  title: `History — ${APP_NAME}`,
  description: "Puzzles you have finished on this phone.",
};

export default function HistoryPage() {
  return <HistoryScreen />;
}
