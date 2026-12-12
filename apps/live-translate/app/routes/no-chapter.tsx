import { Alert, Card, Stack } from "@gdgjp/design-system";
import { redirect } from "react-router";
import { getAuth } from "~/features/auth/auth.server";
import { ClaimsUnavailableError, fetchChapterForUser } from "~/features/auth/chapter.server";
import type { Route } from "./+types/no-chapter";

export function meta() {
  return [{ title: "チャプター参加が必要です — GDG Japan Live Translate" }];
}

export async function loader(args: Route.LoaderArgs) {
  const env = args.context.cloudflare.env;
  const user = await getAuth(env).getSessionUser(args.request);
  if (!user) throw redirect("/signin?return_to=%2Fno-chapter");
  try {
    const chapter = await fetchChapterForUser(env, args.request);
    if (chapter) throw redirect("/");
  } catch (error) {
    if (error instanceof ClaimsUnavailableError) throw redirect("/signin?return_to=%2Fno-chapter");
    throw error;
  }
  return { accountsUrl: env.ACCOUNTS_URL };
}

export default function NoChapterPage({ loaderData }: Route.ComponentProps) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-md">
        <Card>
          <Stack>
            <h1 className="text-2xl font-semibold">GDG チャプターへの参加が必要です</h1>
            <Alert tone="warning" title="利用権限を確認できませんでした">
              このツールを利用するには GDG Accounts でチャプターへ所属する必要があります。
            </Alert>
            <a href={`${loaderData.accountsUrl}/onboarding`} className="gdg-link font-semibold">
              accounts.gdgs.jp でオンボーディングを行う
            </a>
          </Stack>
        </Card>
      </div>
    </main>
  );
}
