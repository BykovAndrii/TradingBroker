// Course block. Static markup only: no pop-ups, no delays, never inside a form or a table,
// so it cannot get in the way of a test. data-analytics marks the links for click tracking.

import { courseUrl, hasExternalCourse, type CoursePlacement } from "../lib/course";

export function CourseBlock({ placement }: { placement: CoursePlacement }) {
  const external = hasExternalCourse ? { target: "_blank", rel: "noopener" } : {};
  return (
    <aside className="course-block" aria-label="Course" data-testid="course-block" data-placement={placement}>
      <h2>Write the tests for this app with a mentor</h2>
      <p>
        A practical course on Playwright and TypeScript built on this sandbox: locators, page objects, API tests, CI,
        and where AI actually saves time.
      </p>
      <a className="btn btn-secondary" href={courseUrl(placement)} data-analytics="course-link" data-placement={placement} {...external}>
        About the course
      </a>
    </aside>
  );
}
