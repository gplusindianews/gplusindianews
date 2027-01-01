import { missingPage, publicPage, publicStories, publicStory, storyPage } from "../connector/pages.js";

// /news/<id>, see the rewrites in vercel.json.
export default publicPage("text/html; charset=utf-8", async (params, query) => {
  const story = await publicStory(String(params.get("id") ?? query.id ?? ""));
  if (!story) return { status: 404, text: missingPage() };
  const more = await publicStories(11).catch(() => []);
  return { text: storyPage(story, more.filter((s) => s.id !== story.id).slice(0, 10)) };
});
