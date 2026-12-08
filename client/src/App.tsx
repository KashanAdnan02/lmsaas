import { useEffect, type ReactElement } from 'react'
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router'
import { H1, Logo } from './components/ui'
import { SessionProvider } from './lib/session'
import { AcceptInvite, CreateAcademy, SignIn, SignUp, VerifyCertificate } from './pages/auth'
import { Announcements, ClassAttendance, CourseOutlineBuilder, CreateAssignment, InstructorAssignments, InstructorDashboard } from './pages/instructor'
import { NextReview, ReviewQueue, ReviewSubmission } from './pages/mentor'
import { BatchDetail, ManageStudents, OwnerDashboard, OwnerFees, OwnerSettings, PeopleInvites, PlanBilling, ProgramsBatches } from './pages/owner'
import { MyProgress, StudentAssignment, StudentAssignments, StudentCertificate, StudentCourseOutline, StudentDashboard, StudentFees } from './pages/student'

type Screen = { path: string; title: string; el: ReactElement; hidden?: boolean }

const GROUPS: { name: string; screens: Screen[] }[] = [
  {
    name: 'Onboarding',
    screens: [
      { path: '/', title: 'Sign in', el: <SignIn /> },
      { path: '/signup', title: 'Sign up', el: <SignUp /> },
      { path: '/onboarding/academy', title: 'Create academy', el: <CreateAcademy /> },
      { path: '/invite', title: 'Accept invite', el: <AcceptInvite /> },
      { path: '/verify', title: 'Public certificate verify', el: <VerifyCertificate /> },
      { path: '/verify/:code', title: 'Verify certificate', el: <VerifyCertificate />, hidden: true },
    ],
  },
  {
    name: 'Owner',
    screens: [
      { path: '/owner', title: 'Owner dashboard', el: <OwnerDashboard /> },
      { path: '/owner/students', title: 'Manage students', el: <ManageStudents /> },
      { path: '/owner/fees', title: 'Fees & payments', el: <OwnerFees /> },
      { path: '/owner/batches', title: 'Programs & batches', el: <ProgramsBatches /> },
      { path: '/owner/batches/:batchId', title: 'Batch detail', el: <BatchDetail />, hidden: true },
      { path: '/owner/people', title: 'People & invites', el: <PeopleInvites /> },
      { path: '/owner/billing', title: 'Plan & billing', el: <PlanBilling /> },
      { path: '/owner/settings', title: 'Settings', el: <OwnerSettings /> },
    ],
  },
  {
    name: 'Instructor',
    screens: [
      { path: '/instructor', title: 'Instructor dashboard', el: <InstructorDashboard /> },
      { path: '/instructor/attendance', title: 'Class & attendance', el: <ClassAttendance /> },
      { path: '/instructor/assignments/new', title: 'Create assignment', el: <CreateAssignment /> },
      { path: '/instructor/announcements', title: 'Announcements', el: <Announcements /> },
      { path: '/instructor/outline', title: 'Course outline builder', el: <CourseOutlineBuilder /> },
      { path: '/instructor/assignments', title: 'Assignments & submissions', el: <InstructorAssignments /> },
    ],
  },
  {
    name: 'Mentor',
    screens: [
      { path: '/mentor', title: 'Review queue', el: <ReviewQueue /> },
      { path: '/mentor/review', title: 'Next review', el: <NextReview /> },
      { path: '/mentor/review/:submissionId', title: 'Review submission', el: <ReviewSubmission />, hidden: true },
    ],
  },
  {
    name: 'Student',
    screens: [
      { path: '/student', title: 'Student dashboard', el: <StudentDashboard /> },
      { path: '/student/assignments', title: 'Assignments', el: <StudentAssignments /> },
      { path: '/student/assignments/:assignmentId', title: 'Assignment & submit', el: <StudentAssignment />, hidden: true },
      { path: '/student/progress', title: 'My progress', el: <MyProgress /> },
      { path: '/student/certificate', title: 'Certificate', el: <StudentCertificate /> },
      { path: '/student/outline', title: 'Course outline', el: <StudentCourseOutline /> },
      { path: '/student/fees', title: 'Fees', el: <StudentFees /> },
    ],
  },
]

function ScreenIndex() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface px-4 py-5 sm:px-8">
        <Logo />
      </header>
      <div className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 py-10 sm:px-6">
        <H1>All screens</H1>
        <p className="m-0 text-sm text-muted">Pages inside an area need you to sign in with an account that has that role.</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-6">
          {GROUPS.map((g) => (
            <section key={g.name} className="flex flex-col gap-2 rounded-[10px] border border-line bg-surface p-5">
              <h2 className="m-0 mb-1 font-serif text-lg font-semibold">{g.name}</h2>
              {g.screens
                .filter((s) => !s.hidden)
                .map((s) => (
                  <Link key={s.path} to={s.path} className="flex justify-between gap-2 text-sm font-medium no-underline">
                    {s.title}
                    <span className="font-mono text-xs font-normal text-muted">{s.path}</span>
                  </Link>
                ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          {GROUPS.flatMap((g) => g.screens).map((s) => (
            <Route key={s.path} path={s.path} element={s.el} />
          ))}
          <Route path="/screens" element={<ScreenIndex />} />
          <Route path="*" element={<ScreenIndex />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  )
}
