import type { ChapterRole } from "./auth";

export type DirectoryResult<T, Code extends string> =
  | ({ ok: true } & T)
  | { ok: false; code: Code | "forbidden" | "internal_error" };

export type DirectoryMember = {
  userId: string;
  name: string;
  email: string;
  chapterId: number;
  chapterSlug: string;
  chapterName: string;
  role: ChapterRole;
};

export type DirectoryEmailMatch = {
  emailNormalized: string;
  image: string | null;
};

export type DirectorySearchHit = {
  name: string;
  email: string;
  image: string | null;
};

export type ListDirectoryMembersInput = {
  actorSub: string;
  chapterIds: number[];
  roles?: ChapterRole[];
};

export type FindUsersByEmailInput = {
  actorSub: string;
  emails: string[];
};

export type SearchDirectoryUsersInput = {
  actorSub: string;
  query: string;
};

export type ListDirectoryMembersResult = DirectoryResult<
  { members: DirectoryMember[] },
  "invalid_chapter_ids" | "too_many_chapters" | "invalid_roles"
>;

export type FindUsersByEmailResult = DirectoryResult<
  { users: DirectoryEmailMatch[] },
  "invalid_emails" | "too_many_emails"
>;

export type SearchDirectoryUsersResult = DirectoryResult<
  { users: DirectorySearchHit[] },
  "invalid_query"
>;

export interface DirectoryService {
  listChapterMembers(input: ListDirectoryMembersInput): Promise<ListDirectoryMembersResult>;
  findUsersByEmail(input: FindUsersByEmailInput): Promise<FindUsersByEmailResult>;
  searchUsers(input: SearchDirectoryUsersInput): Promise<SearchDirectoryUsersResult>;
}
