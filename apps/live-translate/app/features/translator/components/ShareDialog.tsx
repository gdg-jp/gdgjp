import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Icons,
  Input,
  Spinner,
} from "@gdgjp/design-system";
import { useTransientValue } from "@gdgjp/gdg-lib/react";
import { QRCodeCanvas } from "qrcode.react";
import { useRef } from "react";
import type { RoomShareState } from "../use-translator-session";

export type ShareTarget = "attendee" | "projector";

export interface ShareDialogProps {
  target: ShareTarget | null;
  onOpenChange: (open: boolean) => void;
  roomShare: RoomShareState;
  canOperate: boolean;
  onStartRoomShare: () => void;
  onStopRoomShare: () => void;
  onOpenLocalDisplay?: () => void;
}

const COPY_FEEDBACK_MS = 2000;
const QR_PREVIEW_STYLE = { width: 220, height: 220 };

const SHARE_COPY: Record<ShareTarget, { title: string; description: string; file: string }> = {
  attendee: {
    title: "参加者用ページ",
    description:
      "参加者が自分のスマートフォンで字幕を読めるページです。ログインは不要です。QR コードをスライドに載せるか、URL を配ってください。",
    file: "attendee",
  },
  projector: {
    title: "会場ディスプレイ",
    description:
      "プロジェクターや大型モニターに字幕を大きく映すページです。この PC につないだ画面に映すか、別の PC で URL を開いてください。",
    file: "venue-display",
  },
};

export function ShareDialog({
  target,
  onOpenChange,
  roomShare,
  canOperate,
  onStartRoomShare,
  onStopRoomShare,
  onOpenLocalDisplay,
}: ShareDialogProps) {
  const [copied, showCopied] = useTransientValue<boolean>(COPY_FEEDBACK_MS);
  const qrRef = useRef<HTMLCanvasElement | null>(null);
  const copy = target ? SHARE_COPY[target] : SHARE_COPY.attendee;
  const url = target === "projector" ? roomShare.projectorUrl : roomShare.watchUrl;
  const isPreparing = roomShare.active && url.length === 0;

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showCopied(true);
    } catch {}
  };

  const handleDownloadQr = () => {
    const canvas = qrRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `gdg-live-translate-${copy.file}-qr.png`;
    link.click();
  };

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="lt-share-dialog">
        <div className="space-y-1.5 pr-8">
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </div>

        {target === "projector" && onOpenLocalDisplay && (
          <Button
            variant="primary"
            size="md"
            fullWidth
            className="lt-touch-target"
            onClick={onOpenLocalDisplay}
          >
            <Icons name="ExternalLink" size={16} aria-hidden="true" />
            この PC の別ウィンドウで開く
          </Button>
        )}

        {roomShare.error && (
          <Alert tone="danger" title="共有ページを用意できませんでした">
            {roomShare.error}
          </Alert>
        )}

        {!roomShare.active ? (
          <Button
            variant={target === "projector" ? "outline" : "primary"}
            size="md"
            fullWidth
            className="lt-touch-target"
            disabled={!canOperate}
            onClick={onStartRoomShare}
          >
            <Icons name="Link" size={16} aria-hidden="true" />
            共有用の URL と QR コードを作る
          </Button>
        ) : isPreparing ? (
          <div className="flex min-h-40 items-center justify-center gap-2 text-sm text-muted">
            <Spinner label="準備中" />
            共有ページを準備しています…
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-2">
              <div className="lt-share-qr">
                <QRCodeCanvas
                  ref={qrRef}
                  value={url}
                  size={512}
                  marginSize={2}
                  style={QR_PREVIEW_STYLE}
                  title={`${copy.title}の QR コード`}
                />
              </div>
              <Badge tone={roomShare.status === "connected" ? "success" : "info"}>
                {roomShare.viewerCount} 台が閲覧中
              </Badge>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="lt-share-url" className="text-xs font-semibold text-muted">
                URL
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="lt-share-url"
                  aria-label={`${copy.title}の URL`}
                  value={url}
                  readOnly
                  className="font-mono text-xs"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className="lt-touch-target shrink-0"
                  onClick={() => {
                    void handleCopy();
                  }}
                >
                  <Icons name={copied ? "Check" : "Copy"} size={14} aria-hidden="true" />
                  {copied ? "コピーしました" : "コピー"}
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="md" className="lt-touch-target" asChild>
                <a href={url} target="_blank" rel="noreferrer">
                  <Icons name="ExternalLink" size={16} aria-hidden="true" />
                  新しいタブで開く
                </a>
              </Button>
              <Button
                variant="outline"
                size="md"
                className="lt-touch-target"
                onClick={handleDownloadQr}
              >
                <Icons name="Download" size={16} aria-hidden="true" />
                QR コードを保存
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
              <p className="text-xs text-muted">
                共有をやめると、配った URL では字幕が見られなくなります。
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="lt-touch-target shrink-0"
                onClick={onStopRoomShare}
              >
                共有をやめる
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
