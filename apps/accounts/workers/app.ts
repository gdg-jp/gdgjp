import { AsyncLocalStorage } from "node:async_hooks";
import { WorkerEntrypoint } from "cloudflare:workers";
import type {
  DirectoryService as DirectoryServiceContract,
  FindUsersByEmailInput,
  ListChapterMembersInput,
  ListDirectoryMembersInput,
  ListRegisteredEmailsInput,
  ListUserAvatarsByEmailsInput,
  MeetDirectoryService as MeetDirectoryServiceContract,
  SearchDirectoryUsersInput,
} from "@gdgjp/gdg-lib";
import { createRequestHandler } from "react-router";
import { warmAuth } from "~/features/auth/auth.server";
import { seedBetterAuthAsyncLocalStorage } from "~/features/auth/seed-better-auth-als.server";
import { reconcileSsoCookie } from "~/features/auth/sso-cookie.server";
import {
  findDirectoryUsersByEmail,
  listDirectoryMembers,
  searchDirectoryUsers,
} from "~/features/directory/directory.server";
import {
  listMeetChapterMembers,
  listMeetRegisteredEmails,
  listMeetUserAvatarsByEmails,
} from "~/features/directory/meet-directory.server";
import { seedClients } from "~/features/oauth/seed-clients.server";
import { drainUnreadBody } from "~/lib/unread-body.server";

// Keep a static node:async_hooks import in the Worker entry so the isolate
// loads AsyncLocalStorage outside any request I/O context.
void AsyncLocalStorage;

seedBetterAuthAsyncLocalStorage();

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env?.MODE ?? "production",
);

let e2eSeedPromise: Promise<void> | undefined;

function seedE2eClients(env: Env): Promise<void> {
  if (!e2eSeedPromise) {
    e2eSeedPromise = seedClients(env)
      .then(() => undefined)
      .catch((error) => {
        e2eSeedPromise = undefined;
        throw error;
      });
  }
  return e2eSeedPromise;
}

export class DirectoryService extends WorkerEntrypoint<Env> implements DirectoryServiceContract {
  listChapterMembers(input: ListDirectoryMembersInput) {
    return listDirectoryMembers(this.env.DB, input);
  }

  findUsersByEmail(input: FindUsersByEmailInput) {
    return findDirectoryUsersByEmail(this.env.DB, input);
  }

  searchUsers(input: SearchDirectoryUsersInput) {
    return searchDirectoryUsers(this.env.DB, input);
  }
}

export class MeetDirectoryService
  extends WorkerEntrypoint<Env>
  implements MeetDirectoryServiceContract
{
  listChapterMembers(input: ListChapterMembersInput) {
    return listMeetChapterMembers(this.env.DB, input);
  }

  listUserAvatarsByEmails(input: ListUserAvatarsByEmailsInput) {
    return listMeetUserAvatarsByEmails(this.env.DB, input);
  }

  listRegisteredEmails(input: ListRegisteredEmailsInput) {
    return listMeetRegisteredEmails(this.env.DB, input);
  }
}

export default {
  async fetch(request, env, ctx) {
    // Anchor betterAuth `$context` init to waitUntil so client abort cannot
    // poison the module-scoped init promise for the rest of this isolate.
    ctx.waitUntil(warmAuth(env));
    if (env.E2E_TEST_MODE === "true") await seedE2eClients(env);
    const response = await requestHandler(request, { cloudflare: { env, ctx } });
    await drainUnreadBody(request);
    return reconcileSsoCookie(env, request, response).catch((error: unknown) => {
      console.warn("SSO cookie reconciliation failed", error);
      return response;
    });
  },
} satisfies ExportedHandler<Env>;
