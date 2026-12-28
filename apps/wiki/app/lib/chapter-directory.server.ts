import { type DirectoryChapter, fetchChapterDirectory } from "@gdgjp/gdg-lib";

export type WikiDirectoryChapter = Omit<DirectoryChapter, "id"> & { id: string };

export async function loadChapterDirectory(
  env: Parameters<typeof fetchChapterDirectory>[0],
  query = "",
): Promise<WikiDirectoryChapter[]> {
  const chapters = await fetchChapterDirectory(env, query);
  return chapters.map((chapter) => ({ ...chapter, id: String(chapter.id) }));
}
