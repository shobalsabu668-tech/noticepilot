import type { Metadata } from "next";
import { SetupWizard } from "@/components/onboarding/setup-wizard";

export const metadata: Metadata = { title: "Get started" };

/** "Get Started": a guided setup that ends with a dated plan. */
export default function StartPage() {
  return <SetupWizard />;
}
