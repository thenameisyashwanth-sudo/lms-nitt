import { expect, test, type Page } from '@playwright/test';

const password = process.env.LMS_E2E_PASSWORD ?? 'Nitt@2026';

const roleWorkflows = [
  {
    name: 'Student',
    email: process.env.LMS_E2E_STUDENT_EMAIL ?? 'student.cse@nitt.edu',
    roleCode: 'STUDENT',
    navigation: 'Assessments & Marks',
    route: '/assessments',
  },
  {
    name: 'Faculty',
    email: process.env.LMS_E2E_FACULTY_EMAIL ?? 'faculty.cse@nitt.edu',
    roleCode: 'FACULTY',
    navigation: 'Assessments & Marks',
    route: '/assessments',
    scopeType: 'COURSE_OFFERING',
  },
  {
    name: 'HOD',
    email: process.env.LMS_E2E_HOD_EMAIL ?? 'hod.cse@nitt.edu',
    roleCode: 'HOD',
    navigation: 'Timetable',
    route: '/timetable',
  },
  {
    name: 'Dean Academics',
    email: process.env.LMS_E2E_DEAN_EMAIL ?? 'dean.acad@nitt.edu',
    roleCode: 'DEAN_ACADEMICS',
    navigation: 'Reports & Exports',
    route: '/reports',
  },
  {
    name: 'Admin',
    email: process.env.LMS_E2E_ADMIN_EMAIL ?? 'admin@nitt.edu',
    roleCode: 'ADMIN',
    navigation: 'Users & Settings',
    route: '/admin/users',
  },
] as const;

interface LoginResponse {
  data: {
    assignments: Array<{
      id: string;
      roleCode: string;
      roleName: string;
      scopeType: string;
      scopeLabel: string;
    }>;
  };
}

async function signIn(page: Page, email: string): Promise<LoginResponse> {
  await page.goto('/login', { waitUntil: 'domcontentloaded' });
  const loginResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/auth/login')
  );
  await page.getByLabel('Institutional email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  const response = await loginResponsePromise;
  expect(response.ok(), `Login failed for ${email}`).toBeTruthy();
  await expect(page).not.toHaveURL(/\/login$/);
  return (await response.json()) as LoginResponse;
}

async function selectAssignment(
  page: Page,
  assignment: LoginResponse['data']['assignments'][number],
  assignmentCount: number
): Promise<void> {
  const roleSwitcher = page.getByRole('button', { name: /^Switch appointment:/ });
  if (assignmentCount === 1 && (await roleSwitcher.count()) === 0) return;
  await expect(roleSwitcher).toHaveCount(1);
  await roleSwitcher.click();
  const menu = page.getByText('Your appointments', { exact: false }).locator('..');
  const option = menu
    .getByRole('button')
    .filter({ hasText: assignment.roleName })
    .filter({ hasText: assignment.scopeLabel });
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(roleSwitcher).toHaveAttribute('aria-expanded', 'false');
}

async function confirmNavigation(
  page: Page,
  navigate: () => Promise<unknown>
): Promise<void> {
  const dialogPromise = page.waitForEvent('dialog');
  const navigationPromise = navigate();
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe('confirm');
  await dialog.dismiss();
  await navigationPromise;
}

async function signOut(page: Page): Promise<void> {
  const logoutResponsePromise = page.waitForResponse((response) =>
    response.url().includes('/auth/logout')
  );
  await page.getByRole('button', { name: /^Sign out$/i }).click();
  const logoutResponse = await logoutResponsePromise;
  expect(logoutResponse.ok(), 'Logout request should succeed').toBeTruthy();
  await expect(page).toHaveURL(/\/login$/);
}

for (const workflow of roleWorkflows) {
  test(`${workflow.name} can sign in, use its workspace, and sign out`, async ({ page }) => {
    const login = await signIn(page, workflow.email);
    const assignment = login.data.assignments.find(
      (candidate) =>
        candidate.roleCode === workflow.roleCode &&
        (!('scopeType' in workflow) || candidate.scopeType === workflow.scopeType)
    );
    expect(assignment, `${workflow.name} assignment is missing`).toBeDefined();
    await selectAssignment(page, assignment!, login.data.assignments.length);

    await page.getByRole('link', { name: workflow.navigation, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${workflow.route.replace('/', '\\/')}$`));

    await signOut(page);
  });
}

test('active role selection is sent with subsequent API requests', async ({ page }) => {
  const login = await signIn(page, 'hod.cse@nitt.edu');
  const facultyAssignment = login.data.assignments.find(
    (assignment) =>
      assignment.roleCode === 'FACULTY' && assignment.scopeType === 'COURSE_OFFERING'
  );
  expect(facultyAssignment, 'HoD account should have its Faculty assignment').toBeDefined();

  await selectAssignment(page, facultyAssignment!, login.data.assignments.length);
  const contextRequestPromise = page.waitForRequest((request) =>
    request.url().includes('/assessments/courses-context')
  );
  await page.getByRole('link', { name: 'Assessments & Marks', exact: true }).click();
  const contextRequest = await contextRequestPromise;
  expect(contextRequest.headers()['x-active-role-assignment']).toBe(facultyAssignment!.id);
  await expect(page).toHaveURL(/\/assessments$/);
  await page.getByRole('button', { name: 'Sign Out' }).click();
});

test('unsaved marks guard sidebar, brand, back, and forward navigation', async ({ page }) => {
  const login = await signIn(page, 'faculty.cse@nitt.edu');
  const facultyAssignment = login.data.assignments.find(
    (assignment) =>
      assignment.roleCode === 'FACULTY' && assignment.scopeType === 'COURSE_OFFERING'
  );
  expect(facultyAssignment, 'Faculty course-offering assignment is missing').toBeDefined();
  await selectAssignment(page, facultyAssignment!, login.data.assignments.length);

  await page.getByRole('link', { name: 'Assessments & Marks' }).click();
  await expect(page).toHaveURL(/\/assessments$/);
  const marksInput = page.getByRole('spinbutton', { name: /^Marks for/ }).first();
  await expect(marksInput).toBeVisible();
  await expect(marksInput).toBeEnabled();

  await page.getByRole('link', { name: 'Learning Materials' }).click();
  await expect(page).toHaveURL(/\/materials$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/assessments$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/materials$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/assessments$/);

  const originalMark = await marksInput.inputValue();
  await marksInput.fill(originalMark === '16' ? '17' : '16');
  await expect(page.getByText('You have unsaved draft mark changes.')).toBeVisible();
  await confirmNavigation(page, () =>
    page.getByRole('link', { name: 'Learning Materials' }).click()
  );
  await expect(page).toHaveURL(/\/assessments$/);

  await confirmNavigation(page, () =>
    page
      .getByRole('link', { name: 'National Institute of Technology, Tiruchirappalli dashboard' })
      .click()
  );
  await expect(page).toHaveURL(/\/assessments$/);

  await confirmNavigation(page, () => page.goBack());
  await expect(page).toHaveURL(/\/assessments$/);

  await confirmNavigation(page, () => page.goForward());
  await expect(page).toHaveURL(/\/assessments$/);
});

test('Admin user table remains usable without page-level horizontal overflow on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const login = await signIn(page, 'admin@nitt.edu');
  const adminAssignment = login.data.assignments.find(
    (assignment) => assignment.roleCode === 'ADMIN'
  );
  expect(adminAssignment, 'Admin assignment is missing').toBeDefined();
  await selectAssignment(page, adminAssignment!, login.data.assignments.length);

  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('link', { name: 'Users & Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.locator('table').first()).toBeVisible();
  const hasPageOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasPageOverflow, 'The mobile page should not scroll horizontally').toBe(false);
});
