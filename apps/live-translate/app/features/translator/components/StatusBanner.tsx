import { Alert, Button, Inline } from "@gdgjp/design-system";
import type { SessionNotice } from "../use-translator-session";

export interface StatusBannerProps {
  canOperate: boolean;
  micSupported: boolean;
  tabSupported: boolean;
  hydrated: boolean;
  notice: SessionNotice | null;
  onRetry: () => void;
  onDismiss: () => void;
}

export function StatusBanner({
  canOperate,
  micSupported,
  tabSupported,
  hydrated,
  notice,
  onRetry,
  onDismiss,
}: StatusBannerProps) {
  const showPermissionAlert = !canOperate;
  const showUnsupportedAlert = hydrated && (!micSupported || !tabSupported);
  if (!showPermissionAlert && !showUnsupportedAlert && !notice) {
    return null;
  }

  return (
    <div className="lt-status-banner lt-controls-inner space-y-3 px-4 pt-3">
      {showPermissionAlert && (
        <Alert tone="warning" title="閲覧のみ可能（オーガナイザー権限が必要です）">
          翻訳セッションの開始には、所属 GDG
          チャプターのオーガナイザー権限が必要です。権限が必要な場合はチャプター運営者へお問い合わせください。
        </Alert>
      )}
      {showUnsupportedAlert && (
        <Alert tone="warning" title="一部の音声キャプチャ機能が利用できません">
          推奨ブラウザはデスクトップ版 Google Chrome / Microsoft Edge の最新安定版です。
        </Alert>
      )}
      {notice && (
        <Alert tone={notice.tone} title={notice.title}>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
            <span>{notice.description}</span>
            <Inline>
              {notice.canRetry && (
                <Button variant="outline" size="sm" onClick={onRetry}>
                  再接続
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={onDismiss}>
                閉じる
              </Button>
            </Inline>
          </div>
        </Alert>
      )}
    </div>
  );
}
