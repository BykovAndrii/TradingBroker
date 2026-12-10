// Where the course links go. VITE_COURSE_URL is set at build time (npm run build:web);
// until the course has a page, the links lead to /learn inside the app.

export type CoursePlacement = "menu" | "home" | "rules" | "welcome" | "learn" | "footer";

const COURSE_URL = (import.meta.env.VITE_COURSE_URL as string | undefined)?.trim() || "";

export const hasExternalCourse = COURSE_URL !== "";

// UTM tags tell analytics which place on the site sent the visitor
export function courseUrl(placement: CoursePlacement): string {
  if (!hasExternalCourse) return "/learn";
  const url = new URL(COURSE_URL);
  url.searchParams.set("utm_source", "broker-sandbox");
  url.searchParams.set("utm_medium", "app");
  url.searchParams.set("utm_campaign", "course");
  url.searchParams.set("utm_content", placement);
  return url.toString();
}

export const AUTHOR = {
  name: "Andrii Bykov",
  linkedIn: "https://www.linkedin.com/in/andrii-bykov-933357a8/",
};
