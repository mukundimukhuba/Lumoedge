import type { Metadata } from "next";
import { RobotConsole } from "@/components/robot-console";

export const metadata: Metadata = {
  title: "Console",
  description: "Lumoedge robot console — host and run your edge.",
};

export default function AppShellPage() {
  return <RobotConsole />;
}
