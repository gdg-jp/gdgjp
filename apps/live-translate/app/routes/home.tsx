import { useState } from "react";
import { requireOperatorPageAccess } from "~/features/auth/access.server";
import { resolveLiveTranslateModel } from "~/features/translation/ephemeral-token.server";
import { ContextDrawer } from "~/features/translator/components/ContextDrawer";
import { ControlHeader } from "~/features/translator/components/ControlHeader";
import { DisplaySettingsPopover } from "~/features/translator/components/DisplaySettingsPopover";
import { OperatorDock } from "~/features/translator/components/OperatorDock";
import { ShareDialog, type ShareTarget } from "~/features/translator/components/ShareDialog";
import { StatusBanner } from "~/features/translator/components/StatusBanner";
import { SubtitleStream } from "~/features/translator/components/SubtitleStream";
import {
  type SettingsSheetTab,
  TranslationSettingsSheet,
} from "~/features/translator/components/TranslationSettingsSheet";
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsSheetTab>("vad");
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const session = useTranslatorSession({
    canOperate: loaderData.canOperate,
  });

  const handleOpenDisplayWindow = () => {
    if (typeof window !== "undefined") {
      window.open("/display", "_blank");
    }
  };

  const ensureRoomShare = () => {
    if (loaderData.canOperate && !session.roomShare.active) {
      void session.startRoomShare();
    }
  };

  const handleOpenShare = (target: ShareTarget) => {
    setShareTarget(target);
    ensureRoomShare();
  };

  const handleStart = () => {
    void session.startSession();
    ensureRoomShare();
  };

  const handleOpenSettings = (tab: SettingsSheetTab = "vad") => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  return (
    <div className="lt-shell">
      <ControlHeader
        user={loaderData.user}
        accountsUrl={loaderData.accountsUrl}
        connectionStatus={session.connectionStatus}
        statusDetail={session.statusDetail}
        vadEnabled={session.vadSettings.enabled}
        vadSpeaking={session.vadSpeaking}
        bidirectional={session.bidirectional}
        activeDirection={session.activeDirection}
        isRoomSharing={session.roomShare.active}
        roomViewerCount={session.roomShare.viewerCount}
        hasContextContent={session.contextValidation.hasContent}
        contextOverLimit={session.contextValidation.isOverLimit}
        isContextApplied={session.isContextApplied}
        hasUnappliedContextChanges={session.hasUnappliedContextChanges}
        onOpenShare={handleOpenShare}
        onOpenContextDrawer={() => setContextDrawerOpen(true)}
        onOpenSettings={handleOpenSettings}
        displayControls={
          <DisplaySettingsPopover
            settings={session.displaySettings}
            targetLanguageCode={session.targetLanguageCode}
            bidirectional={session.bidirectional}
            onUpdateSettings={session.updateDisplaySettings}
            onClearSubtitles={session.clearSubtitles}
            hasSubtitles={session.subtitles.length > 0}
          />
        }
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
        isPaused={session.isPaused}
        bidirectional={session.bidirectional}
      />

      <OperatorDock
        canOperate={loaderData.canOperate}
        isRunning={session.isRunning}
        isPaused={session.isPaused}
        hasActivePipeline={session.hasActivePipeline}
        devices={session.devices}
        selectedDeviceId={session.selectedDeviceId}
        selectedMicIds={session.selectedMicIds}
        useDefaultMic={session.useDefaultMic}
        onToggleMicSelection={session.toggleMicSelection}
        onToggleDefaultMic={session.toggleDefaultMic}
        stagedTabSources={session.stagedTabSources}
        captureTabOnStart={session.captureTabOnStart}
        onCaptureTabOnStartChange={session.setCaptureTabOnStart}
        onStageTabSource={() => {
          void session.stageTabSource();
        }}
        onRemoveStagedTabSource={session.removeStagedTabSource}
        activeSources={session.activeSources}
        onAddLiveTabSource={() => {
          void session.addLiveTabSource("shared");
        }}
        onRemoveLiveSource={session.removeLiveSource}
        targetLanguageCode={session.targetLanguageCode}
        onTargetLanguageChange={session.updateTargetLanguage}
        inputLevel={session.inputLevel}
        usage={session.usageStats}
        activeSourceCount={session.activeSources.length}
        pendingSplitTabTarget={session.pendingSplitTabTarget}
        bidirectional={session.bidirectional}
        micSupported={session.micSupported}
        tabSupported={session.tabSupported}
        contextOverLimit={session.contextValidation.isOverLimit}
        onStart={handleStart}
        onPause={session.pauseSession}
        onResume={() => {
          void session.resumeSession();
        }}
        onStop={session.stopSession}
        onOpenSettings={handleOpenSettings}
        onConnectPendingSplitTab={() => {
          void session.addLiveTabSource("toB");
        }}
      />

      <ShareDialog
        target={shareTarget}
        onOpenChange={(open) => {
          if (!open) setShareTarget(null);
        }}
        roomShare={session.roomShare}
        canOperate={loaderData.canOperate}
        onStartRoomShare={() => {
          void session.startRoomShare();
        }}
        onStopRoomShare={() => {
          void session.stopRoomShare();
        }}
        onOpenLocalDisplay={() => {
          setShareTarget(null);
          handleOpenDisplayWindow();
        }}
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

      <TranslationSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialTab={settingsTab}
        canOperate={loaderData.canOperate}
        isRunning={session.isRunning}
        hasActivePipeline={session.hasActivePipeline}
        audioSource={session.audioSource}
        micSupported={session.micSupported}
        tabSupported={session.tabSupported}
        devices={session.devices}
        selectedDeviceId={session.selectedDeviceId}
        selectedMicIds={session.selectedMicIds}
        additionalMicIds={session.additionalMicIds}
        stagedTabSources={session.stagedTabSources}
        activeSources={session.activeSources}
        onToggleMicSelection={session.toggleMicSelection}
        onToggleAdditionalMic={session.toggleAdditionalMic}
        onStageTabSource={() => {
          void session.stageTabSource();
        }}
        onRemoveStagedTabSource={session.removeStagedTabSource}
        onAddLiveMicSource={(deviceId, direction) => {
          void session.addLiveMicSource(deviceId, direction);
        }}
        onAddLiveTabSource={(direction) => {
          void session.addLiveTabSource(direction);
        }}
        onRemoveLiveSource={session.removeLiveSource}
        inputLevel={session.inputLevel}
        vadSettings={session.vadSettings}
        vadSpeaking={session.vadSpeaking}
        isMonitoringLevel={session.isMonitoringLevel}
        onUpdateVadSettings={session.updateVadSettings}
        onStartLevelMonitor={() => {
          void session.startLevelMonitor();
        }}
        onStopLevelMonitor={() => {
          void session.stopLevelMonitor();
        }}
        echoTargetLanguage={session.echoTargetLanguage}
        onEchoTargetLanguageChange={session.setEchoTargetLanguage}
        bidirectional={session.bidirectional}
        onUpdateBidirectionalSettings={session.updateBidirectionalSettings}
        audienceDisplay={session.audienceDisplay}
        onUpdateAudienceDisplaySettings={session.updateAudienceDisplaySettings}
      />
    </div>
  );
}
