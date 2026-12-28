import type {
  ListChapterMembersInput,
  ListRegisteredEmailsInput,
  ListUserAvatarsByEmailsInput,
  MeetDirectoryMember,
  MeetRpcResult,
  MeetUserAvatar,
} from "@gdgjp/gdg-lib";
import { findDirectoryUsersByEmail, listDirectoryMembers } from "./directory.server";

export function listMeetChapterMembers(
  db: D1Database,
  input: ListChapterMembersInput,
): Promise<MeetRpcResult<{ members: MeetDirectoryMember[] }>> {
  return listDirectoryMembers(db, {
    actorSub: input?.actor?.user?.id,
    chapterIds: input?.chapterIds,
    roles: input?.roles,
  });
}

export async function listMeetUserAvatarsByEmails(
  db: D1Database,
  input: ListUserAvatarsByEmailsInput,
): Promise<MeetRpcResult<{ avatars: MeetUserAvatar[] }>> {
  const result = await findDirectoryUsersByEmail(db, {
    actorSub: input?.actorUserId,
    emails: input?.emails,
  });
  if (!result.ok) return result;
  return {
    ok: true,
    avatars: result.users.flatMap(({ emailNormalized, image }) =>
      image ? [{ emailNormalized, image }] : [],
    ),
  };
}

export async function listMeetRegisteredEmails(
  db: D1Database,
  input: ListRegisteredEmailsInput,
): Promise<MeetRpcResult<{ emails: string[] }>> {
  const result = await findDirectoryUsersByEmail(db, {
    actorSub: input?.actorUserId,
    emails: input?.emails,
  });
  if (!result.ok) return result;
  return { ok: true, emails: result.users.map((user) => user.emailNormalized) };
}
