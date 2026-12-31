"use client";
import { AgentPrompt } from "@/components/settings/AgentPrompt";
import { ChangePassword } from "@/components/settings/ChangePassword";
import { Recruiters } from "@/components/settings/Recruiters";
import { SettingsForm } from "@/components/settings/SettingsForm";
import { SimulatedCalls } from "@/components/settings/SimulatedCalls";
import { PageHeader } from "@/components/shell/PageHeader";
import { ErrorState, Loading } from "@/components/ui/States";
import { api } from "@/lib/api";
import { RARELY, useData } from "@/lib/hooks";

export default function SettingsPage() {
  const settings = useData(() => api.getSettings(), "settings", { every: RARELY });
  // The demo has no accounts to manage, and its strip already moves the clock.
  const { demo, needsSignIn } = api.capabilities;
  return (
    <>
      <PageHeader title="Settings"
        description={demo ? "Calling rules, records and the call assistant." : "Calling rules, records, recruiters and the call assistant."} />
      <div className="grid max-w-[720px] gap-4">
        {settings.loading && <Loading rows={5} />}
        {settings.error && !settings.data && <ErrorState error={settings.error} retry={settings.reload} />}
        {settings.data && <SettingsForm saved={settings.data} onSaved={() => void settings.reload()} />}
        {!demo && <Recruiters />}
        {needsSignIn && <ChangePassword />}
        <AgentPrompt />
        {!demo && <SimulatedCalls />}
      </div>
    </>
  );
}
