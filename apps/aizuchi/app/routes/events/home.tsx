import { Card, EmptyState, PageHeader, Stack } from "@gdgjp/design-system";
import { requireUserWithChapter } from "~/features/auth/access.server";
import { AppLayout } from "~/layouts/AppLayout";
import type { Route } from "./+types/home";

export function meta() {
  return [{ title: "イベント一覧 — Aizuchi" }];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.cloudflare.env;
  const { user } = await requireUserWithChapter(env, request);
  return {
    user: { name: user.name, email: user.email, image: user.image },
    accountsUrl: env.ACCOUNTS_URL,
  };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { user, accountsUrl } = loaderData;
  return (
    <AppLayout user={user} accountsUrl={accountsUrl}>
      <Stack className="[word-break:auto-phrase]">
        <PageHeader title="Aizuchi" />
        <Card>
          <EmptyState
            title="まだイベントがありません"
            description="作成したスライド弾幕イベントがここに表示されます。"
          />
        </Card>
      </Stack>
    </AppLayout>
  );
}
