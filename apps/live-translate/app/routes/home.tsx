import { useState } from "react";
import { requireOperatorPageAccess } from "~/features/auth/access.server";
import { resolveLiveTranslateModel } from "~/features/translation/ephemeral-token.server";
import { ContextDrawer } from "~/features/translator/components/ContextDrawer";
import { ControlHeader } from "~/features/translator/components/ControlHeader";
import { DisplayControlBar } from "~/features/translator/components/DisplayControlBar";
import { StatusBanner } from "~/features/translator/components/StatusBanner";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import { useTranslatorSession } from "~/features/translator/use-translator-session";
import type { Route } from "./+types/home";

export function meta() {
  return [{ title: "GDG Japan Live Translate" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const access = await requireOperatorPageAccess(env, request);
  return {
    user: {
      name: access.user.name,
      email: access.user.email,
      image: access.user.image,
    },
    canOperate: access.canOperate,
    accountsUrl: env.ACCOUNTS_URL,
    modelName: resolveLiveTranslateModel(env),
  };
}

export default function HomePage({ loaderData }: Route.ComponentProps) {
  const [contextDrawerOpen, setContextDrawerOpen] = useState(false);
  const session = useTranslatorSession({
    canOperate: loaderData.canOperate,
  });

  const handleOpenDisplayWindow = () => {
    if (typeof window !== "undefined") {
      window.open("/display", "_blank");
    }
  };

  return (
    <div className="lt-shell">
      <ControlHeader
        user={loaderData.user}
        accountsUrl={loaderData.accountsUrl}
        canOperate={loaderData.canOperate}
        connectionStatus={session.connectionStatus}
        statusDetail={session.statusDetail}
        isRunning={session.isRunning}
        audioSource={session.audioSource}
        onAudioSourceChange={session.setAudioSource}
        devices={session.devices}
        selectedDeviceId={session.selectedDeviceId}
        onSelectedDeviceChange={session.setSelectedDeviceId}
        targetLanguageCode={session.targetLanguageCode}
        onTargetLanguageChange={session.updateTargetLanguage}
        echoTargetLanguage={session.echoTargetLanguage}
        onEchoTargetLanguageChange={session.setEchoTargetLanguage}
        inputLevel={session.inputLevel}
        micSupported={session.micSupported}
        tabSupported={session.tabSupported}
        contextOverLimit={session.contextValidation.isOverLimit}
        isContextApplied={session.isContextApplied}
        hasUnappliedContextChanges={session.hasUnappliedContextChanges}
        onStart={() => {
          void session.startSession();
        }}
        onStop={session.stopSession}
      />

      <DisplayControlBar
        settings={session.displaySettings}
        targetLanguageCode={session.targetLanguageCode}
        onUpdateSettings={session.updateDisplaySettings}
        onClearSubtitles={session.clearSubtitles}
        hasSubtitles={session.subtitles.length > 0}
        onOpenContextDrawer={() => setContextDrawerOpen(true)}
        onOpenDisplayWindow={handleOpenDisplayWindow}
        hasContextContent={session.contextValidation.hasContent}
        contextOverLimit={session.contextValidation.isOverLimit}
        hasUnappliedContextChanges={session.hasUnappliedContextChanges}
      />

      <StatusBanner
        canOperate={loaderData.canOperate}
        micSupported={session.micSupported}
        tabSupported={session.tabSupported}
        hydrated={session.hydrated}
        notice={session.notice}
        onRetry={() => {
          void session.startSession();
        }}
        onDismiss={session.dismissNotice}
      />

      <SubtitleStream
        entries={session.subtitles}
        settings={session.displaySettings}
        targetLanguageCode={session.targetLanguageCode}
        isRunning={session.isRunning}
      />

      <ContextDrawer
        open={contextDrawerOpen}
        onOpenChange={setContextDrawerOpen}
        preset={session.contextPreset}
        validation={session.contextValidation}
        isRunning={session.isRunning}
        isApplied={session.isContextApplied}
        hasUnappliedChanges={session.hasUnappliedContextChanges}
        onUpdatePreset={session.updateContextPreset}
        onClearPreset={session.clearContextPreset}
        onApplyAndReconnect={() => {
          void session.reconnectWithContext();
        }}
      />
    </div>
  );
}
