import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))
vi.mock('../src/services/apiClient.js', () => ({ api: apiMock }))

import LecturerReportsHub from '../src/pages/lecturer/LecturerReportsHub.jsx'

configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 15000 })

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status })

const COURSES = [
  { id: 'c1', course_code: 'CS401', course_name: 'Adv. Software Engineering', status: 'active', academic_year: '2025/2026', semester: 'Semester 2', credit_hours: 4 },
  { id: 'c2', course_code: 'CS402', course_name: 'Cloud Architecture', status: 'active' },
  { id: 'c3', course_code: 'CS403', course_name: 'Data Mining', status: 'archived' },
  { id: 'c4', course_code: 'CS404', course_name: 'Security Engineering', status: 'active' },
]

const att = (id, name, reg, present, late, absent, excused = 0) => ({ student_id: id, full_name: name, registration_number: reg, present, late, absent, excused, attended: present + late, counted_sessions: present + late + absent })
const perf = (id, name, reg, total, graded) => ({ student_id: id, full_name: name, registration_number: reg, weighted_total: total, weight_graded: graded, weighted_percent: graded ? (total / graded) * 100 : null })

// CS401: attendance 12/16 = 75%, marks 90/70/40/60 = 65%, submissions 7/8, one student (Marcus) flagged for both
const DATA = {
  c1: {
    attendance: { summary: { students: 4 }, students: [att('s1', 'Elena Rostova', 'REG-1', 4, 0, 0), att('s2', 'Tariq Al-Mansoor', 'REG-2', 3, 0, 1), att('s3', 'Marcus Vance', 'REG-3', 2, 0, 2, 1), att('s4', 'Chloe Bennett', 'REG-4', 2, 1, 1)], sessions: [{ session_id: 'a' }, { session_id: 'b' }] },
    performance: { students: [perf('s1', 'Elena Rostova', 'REG-1', 45, 50), perf('s2', 'Tariq Al-Mansoor', 'REG-2', 35, 50), perf('s3', 'Marcus Vance', 'REG-3', 20, 50), perf('s4', 'Chloe Bennett', 'REG-4', 30, 50)], assessments: [{ assessment_id: 'x1' }] },
    submissions: { assignments: [{ assignment_id: 'g1', title: 'Design Doc', enrolled: 4, total_submissions: 3, late: 1, missing: 1, graded: 2 }, { assignment_id: 'g2', title: 'Lab 2', enrolled: 4, total_submissions: 4, late: 0, missing: 0, graded: 4 }] },
  },
  // CS402: nobody enrolled
  c2: { attendance: { students: [], sessions: [] }, performance: { students: [], assessments: [] }, submissions: { assignments: [] } },
  // CS403: attendance 1/4 = 25% (flagged), result 75%, submissions 1/1
  c3: {
    attendance: { students: [att('t1', 'Tom Otieno', 'REG-9', 1, 0, 3)], sessions: [{ session_id: 'z' }] },
    performance: { students: [perf('t1', 'Tom Otieno', 'REG-9', 30, 40)], assessments: [{ assessment_id: 'y1' }, { assessment_id: 'y2' }] },
    submissions: { assignments: [{ assignment_id: 'h1', title: 'Report', enrolled: 1, total_submissions: 1, late: 0, missing: 0, graded: 1 }] },
  },
}

let overrides
function install({ courses = COURSES, data = DATA, fail = {} } = {}) {
  overrides = fail
  apiMock.mockImplementation(async (path) => {
    if (path === '/courses?page_size=100') {
      if (courses instanceof Error) throw courses
      return { items: courses, total: courses.length }
    }
    const m = path.match(/^\/courses\/(c\d+)\/reports\/(attendance|performance|submissions)$/)
    if (m) {
      const failure = overrides[`${m[1]}:${m[2]}`] ?? overrides[m[1]]
      if (failure) throw failure
      if (data[m[1]]) return data[m[1]][m[2]]
      return m[2] === 'submissions' ? { assignments: [] } : { students: [], sessions: [], assessments: [] }
    }
    throw new Error(`unexpected request: ${path}`)
  })
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/lecturer/reports']}>
        <Routes>
          <Route path="/lecturer/reports" element={<LecturerReportsHub />} />
          <Route path="/lecturer/reports/:courseId" element={<p>single unit</p>} />
          <Route path="/lecturer" element={<p>dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const totals = () => within(screen.getByLabelText('All units summary'))
const unit = (code) => screen.getByRole('article', { name: `${code} report` })
const codes = () => screen.getAllByRole('article').map((card) => card.getAttribute('aria-label').replace(' report', ''))
const loaded = async () => waitFor(() => expect(totals().getByLabelText('Overall attendance')).toHaveTextContent('65%'))
const reportCalls = () => apiMock.mock.calls.filter(([path]) => /\/reports\//.test(path))

beforeEach(() => {
  apiMock.mockReset()
})

test('lists every unit you teach with its figures worked out from the report rows', async () => {
  install()
  renderPage()
  await loaded()
  expect(screen.getByRole('heading', { level: 1, name: 'Academic Reports' })).toBeInTheDocument()
  expect(codes()).toEqual(['CS401', 'CS402', 'CS403', 'CS404'])
  const cs401 = within(unit('CS401'))
  expect(cs401.getByText('Adv. Software Engineering')).toBeInTheDocument()
  expect(cs401.getByText('Active course')).toBeInTheDocument()
  expect(cs401.getByText('2025/2026 • Semester 2')).toBeInTheDocument()
  expect(cs401.getByText('4 students')).toBeInTheDocument()
  expect(cs401.getByLabelText('CS401 attendance')).toHaveTextContent('75%')
  expect(cs401.getByLabelText('CS401 attendance')).toHaveTextContent('2 sessions held')
  expect(cs401.getByLabelText('CS401 submissions')).toHaveTextContent('87.5%')
  expect(cs401.getByLabelText('CS401 submissions')).toHaveTextContent('2 assignments • 7/8 received • 1 late')
  expect(cs401.getByLabelText('CS401 submissions')).toHaveTextContent('1 missing')
  expect(cs401.getByLabelText('CS401 marks')).toHaveTextContent('65%')
  expect(cs401.getByLabelText('CS401 marks')).toHaveTextContent('1 assessment • high 90% • low 40%')
})

test('adds the units together into one overview', async () => {
  install()
  renderPage()
  await loaded()
  expect(totals().getByLabelText('Units taught')).toHaveTextContent('4')
  expect(totals().getByText('3 active • 5 enrolments')).toBeInTheDocument()
  // attendance (12 + 1) / (16 + 4); submissions (7 + 1) / (8 + 1); results (260 + 75) / 5
  expect(totals().getByLabelText('Overall attendance')).toHaveTextContent('65%')
  expect(totals().getByText('2 under 75% across all units')).toBeInTheDocument()
  expect(totals().getByLabelText('Overall submission rate')).toHaveTextContent('88.9%')
  expect(totals().getByText('8/9 received • 1 missing')).toBeInTheDocument()
  expect(totals().getByLabelText('Overall average result')).toHaveTextContent('67%')
  expect(totals().getByText('1 under 50% across all units')).toBeInTheDocument()
  expect(totals().getByLabelText('Students needing attention')).toHaveTextContent('2')
})

test('names the students who need attention in each unit', async () => {
  install()
  renderPage()
  await loaded()
  const flagged = within(screen.getByLabelText('CS401 students needing attention'))
  expect(flagged.getByText('Needs attention (1)')).toBeInTheDocument()
  expect(flagged.getByText('Marcus Vance')).toBeInTheDocument()
  expect(flagged.getByText('#REG-3')).toBeInTheDocument()
  expect(flagged.getByText('Needs attention', { selector: 'span' })).toBeInTheDocument()
  const other = within(screen.getByLabelText('CS403 students needing attention'))
  expect(other.getByText('Tom Otieno')).toBeInTheDocument()
  expect(other.getByText('Attendance warning')).toBeInTheDocument()
  expect(within(unit('CS401')).getByText('1 < 75%')).toBeInTheDocument()
  expect(within(unit('CS401')).getByText('1 < 50%')).toBeInTheDocument()
})

test('each unit links to its full report', async () => {
  install()
  renderPage()
  await loaded()
  const link = within(unit('CS403')).getByRole('link', { name: 'Open full report for CS403' })
  expect(link).toHaveAttribute('href', '/lecturer/reports/c3')
  fireEvent.click(link)
  expect(await screen.findByText('single unit')).toBeInTheDocument()
})

test('an empty class says so instead of claiming everyone is fine', async () => {
  install()
  renderPage()
  await loaded()
  const empty = within(unit('CS402'))
  expect(empty.getByText(/No students are actively enrolled in this unit yet/)).toBeInTheDocument()
  expect(empty.queryByText(/Everyone is within/)).not.toBeInTheDocument()
  expect(empty.getByLabelText('CS402 attendance')).toHaveTextContent('—')
  expect(within(unit('CS401')).queryByText(/Everyone is within/)).not.toBeInTheDocument()
})

test('says when reports are not switched on for a unit and shows no figures for it', async () => {
  install({ fail: { c4: httpError(404) } })
  renderPage()
  await loaded()
  const card = within(unit('CS404'))
  expect(card.getByText(/Reports are not switched on for this unit yet/)).toBeInTheDocument()
  expect(card.queryByLabelText('CS404 attendance')).not.toBeInTheDocument()
  expect(totals().getByLabelText('Overall attendance')).toHaveTextContent('65%')
})

test('a failed report is flagged and retried while the rest of the unit still shows', async () => {
  install({ fail: { 'c1:performance': httpError(500) } })
  renderPage()
  await waitFor(() => expect(within(unit('CS401')).getByLabelText('CS401 attendance')).toHaveTextContent('75%'))
  const card = within(unit('CS401'))
  expect(card.getByRole('alert')).toHaveTextContent('The report for this unit could not be loaded')
  expect(card.getByLabelText('CS401 marks')).toHaveTextContent('Not available')
  expect(card.getByLabelText('CS401 submissions')).toHaveTextContent('87.5%')
  overrides = {}
  fireEvent.click(card.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(within(unit('CS401')).getByLabelText('CS401 marks')).toHaveTextContent('65%'))
  expect(within(unit('CS401')).queryByRole('alert')).not.toBeInTheDocument()
})

test('tells you when the report service is rate limiting', async () => {
  install({ fail: { 'c3:attendance': httpError(429) } })
  renderPage()
  await waitFor(() => expect(within(unit('CS403')).getByRole('alert')).toHaveTextContent('Too many report requests just now'))
})

test('searches by code or name and sorts by attention, attendance and result', async () => {
  install()
  renderPage()
  await loaded()
  fireEvent.change(screen.getByLabelText('Search units'), { target: { value: 'mining' } })
  expect(codes()).toEqual(['CS403'])
  fireEvent.change(screen.getByLabelText('Search units'), { target: { value: 'zzz' } })
  expect(screen.getByText(/No unit matches/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Search units'), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('Sort units'), { target: { value: 'attention' } })
  expect(codes()).toEqual(['CS401', 'CS403', 'CS402', 'CS404'])
  fireEvent.change(screen.getByLabelText('Sort units'), { target: { value: 'attendance' } })
  expect(codes().slice(0, 2)).toEqual(['CS403', 'CS401'])
  fireEvent.change(screen.getByLabelText('Sort units'), { target: { value: 'result' } })
  expect(codes().slice(0, 2)).toEqual(['CS401', 'CS403'])
})

describe('export', () => {
  const readBlob = (blob) =>
    new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob)
    })

  async function exportWith(buttonName) {
    const blobs = []
    const names = []
    URL.createObjectURL = vi.fn((blob) => {
      blobs.push(blob)
      return 'blob:x'
    })
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      names.push(this.download)
    })
    fireEvent.click(screen.getByRole('button', { name: buttonName }))
    await waitFor(() => expect(blobs).toHaveLength(1))
    click.mockRestore()
    return { name: names[0], text: await readBlob(blobs[0]) }
  }

  test('the units table downloads as CSV', async () => {
    install()
    renderPage()
    await loaded()
    const { name, text } = await exportWith('Export units CSV')
    const lines = text.split('\n')
    expect(name).toBe('academic-reports-all-units.csv')
    expect(lines[0]).toBe('Unit code,Unit name,Term,Status,Students,Sessions held,Attendance %,Students below 75% attendance,Assignments,Submission rate %,Late,Missing,Assessments,Average result %,Students below 50% result,Students needing attention')
    expect(lines[1]).toBe('CS401,Adv. Software Engineering,2025/2026 Semester 2,active,4,2,75,1,2,87.5,1,1,1,65,1,1')
    expect(lines).toHaveLength(5)
  })

  test('the attention list downloads as CSV', async () => {
    install()
    renderPage()
    await loaded()
    const { name, text } = await exportWith('Export attention list')
    const lines = text.split('\n')
    expect(name).toBe('students-needing-attention.csv')
    expect(lines[0]).toBe('Unit code,Unit name,Student,Registration number,Standing,Attendance %,Result % (of weight marked)')
    expect(lines).toContain('CS401,Adv. Software Engineering,Marcus Vance,REG-3,Needs attention,50,40')
    expect(lines).toContain('CS403,Data Mining,Tom Otieno,REG-9,Attendance warning,25,75')
    expect(lines).toHaveLength(3)
  })
})

test('loads only the first eight units by itself and the rest on request', async () => {
  const many = Array.from({ length: 10 }, (_, index) => ({ id: `c${index + 1}`, course_code: `U${String(index + 1).padStart(2, '0')}`, course_name: `Unit ${index + 1}`, status: 'active' }))
  install({ courses: many, data: {} })
  renderPage()
  await waitFor(() => expect(reportCalls()).toHaveLength(24))
  expect(unit('U09')).toHaveTextContent("Load this unit's report")
  expect(unit('U10')).toHaveTextContent("Load this unit's report")
  fireEvent.click(within(unit('U09')).getByRole('button', { name: "Load this unit's report" }))
  await waitFor(() => expect(reportCalls()).toHaveLength(27))
  expect(reportCalls().filter(([path]) => path.includes('/c9/'))).toHaveLength(3)
  expect(within(unit('U09')).queryByRole('button', { name: "Load this unit's report" })).not.toBeInTheDocument()
})

test('says so when no unit is assigned or the units cannot load', async () => {
  install({ courses: [] })
  const first = renderPage()
  expect(await screen.findByText(/not assigned to any unit yet/)).toBeInTheDocument()
  first.unmount()
  install({ courses: httpError(500) })
  renderPage()
  expect(await screen.findByText('Your units could not be loaded.')).toBeInTheDocument()
  expect(screen.queryByLabelText('All units summary')).not.toBeInTheDocument()
})
