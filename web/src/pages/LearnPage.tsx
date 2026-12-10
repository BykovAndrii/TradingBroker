// About the course this app was built for.

import { Link } from "react-router";
import { AUTHOR, courseUrl, hasExternalCourse } from "../lib/course";

const TOPICS = [
  "TypeScript to the level an automation engineer needs, no more",
  "Locators that survive redesigns: roles, labels, test ids, and when CSS is fine",
  "Page objects, fixtures and test data that do not leak between tests",
  "API tests next to UI tests, and using the API to prepare UI tests",
  "Running in CI with reports, traces and parallel workers",
  "AI tools for writing and fixing tests, once you can review what they produce",
];

export function LearnPage() {
  return (
    <article className="prose learn">
      <h1>Learn test automation on this app</h1>
      <p className="lead">
        Broker Sandbox is the practice project of a course on test automation with Playwright and TypeScript. Every
        quirk you meet here, from the read-only calendar to the asymmetric errors, is there to be tested.
      </p>

      <h2>What the course covers</h2>
      <ul>
        {TOPICS.map((topic) => (
          <li key={topic}>{topic}</li>
        ))}
      </ul>

      <h2>How it works</h2>
      <p>
        Short lessons with homework after each one. Code lives in git from the first day and homework is submitted as
        pull requests, the way a team works. By the end you have your own framework with UI and API tests running in CI,
        in a repository you can show to an employer.
      </p>

      {hasExternalCourse ? (
        <p>
          <a className="btn btn-primary btn-large" href={courseUrl("learn")} data-analytics="course-link" data-placement="learn" target="_blank" rel="noopener">
            Go to the course page
          </a>
        </p>
      ) : (
        <p className="notice">
          The public course is being prepared. Follow{" "}
          <a href={AUTHOR.linkedIn} target="_blank" rel="noopener" data-analytics="author-link" data-placement="learn">
            {AUTHOR.name} on LinkedIn
          </a>{" "}
          to hear when it opens.
        </p>
      )}

      <h2>About the author</h2>
      <p>
        {AUTHOR.name} is a test automation engineer with 11 years in testing and 9 years of teaching. He built this
        sandbox because public practice sites rarely have the cases that come up at work and in interviews.
      </p>

      <p>
        Not ready for a course? Start with the <Link to="/rules">rules</Link> and the <a href="/api/docs">API docs</a>.
        Everything here is free to use.
      </p>
    </article>
  );
}
