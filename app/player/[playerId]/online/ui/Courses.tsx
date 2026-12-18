import type { DstCourse } from "@/lib/dstOnlineParse";
import { priceLabel } from "@/lib/dstOnlineParse";
import { Icon } from "@/app/ui/program/Icon";

function CourseCard({ c }: { c: DstCourse }) {
  const pct = c.lessonsDone !== null && c.lessonCount > 0 ? Math.round((c.lessonsDone / c.lessonCount) * 100) : null;
  return (
    <a className={`card course-card course-${c.status}`} href={c.url} target="_blank" rel="noopener noreferrer">
      <div className="row spread">
        <span className="course-cat">{c.category}</span>
        {c.status === "active" && <span className="pill teal"><span className="dot" /> Active</span>}
        {c.status === "completed" && <span className="pill green"><Icon name="Check" size={11} /> Completed</span>}
        {c.status === "available" && <span className="pill gray">{priceLabel(c)}</span>}
      </div>
      <h3>{c.title}</h3>
      {c.summary && <p>{c.summary}</p>}
      {pct !== null && c.status !== "available" && (
        <div className="course-progress">
          <div className="bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
          <span className="subtle">{c.lessonsDone} of {c.lessonCount} lessons</span>
        </div>
      )}
      <span className="course-open">
        {c.status === "available" ? "View on DST Online" : "Open course"} <Icon name="ArrowUpRight" size={13} />
      </span>
    </a>
  );
}

export function YourCourses({ courses }: { courses: DstCourse[] }) {
  const mine = courses.filter((c) => c.status !== "available");
  return (
    <>
      <div className="section-intro">
        <h2>Your courses</h2>
        <p className="subtle">
          {mine.length === 0 ? "No courses started yet. Pick one below on DST Online." : "Courses on this DST Online account."}
        </p>
      </div>
      {mine.length > 0 && <div className="course-grid">{mine.map((c) => <CourseCard key={c.slug} c={c} />)}</div>}
    </>
  );
}

export function MoreCourses({ courses, connected }: { courses: DstCourse[]; connected: boolean }) {
  const more = courses.filter((c) => c.status === "available");
  if (more.length === 0) return null;
  return (
    <>
      <div className="section-intro">
        <h2>{connected ? "More on DST Online" : "Courses on DST Online"}</h2>
        <p className="subtle">Enroll on DST Online. Your progress shows here once you start.</p>
      </div>
      <div className="course-grid">{more.map((c) => <CourseCard key={c.slug} c={c} />)}</div>
    </>
  );
}
