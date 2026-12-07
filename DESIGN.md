# LMS-NITT — Institutional UI/UX Design System

**Design Goal:** Authoritative, fast, low-eye-strain academic software engineered for daily institutional use by thousands of students, faculty, HoDs, Dean Academics, and sysadmins at NIT Trichy. Zero generic AI gradients, zero heavy WebGL lag, maximum clarity and speed.

## 1. Visual Identity & Color Tokens

### Light Mode (Default for Daytime Lab/Office Use)
- **Canvas Background:** `#F8FAFC`
- **Surface / Cards:** `#FFFFFF` with `1px solid #E2E8F0` border (subtle elevation, never heavy drop shadows)
- **Primary Brand (NITT Academic Navy):** `#0F294A` (hover `#163A66`)
- **Secondary Accent (Institutional Gold/Amber):** `#B45309` / `#D97706`
- **Text Primary:** `#0F172A` · **Text Secondary:** `#475569` · **Text Muted:** `#64748B`
- **Semantic Status Colors:**
  - Approved / Published / Pass: `#047857` (bg `#ECFDF5`, border `#A7F3D0`)
  - Pending / Draft / In Review: `#B45309` (bg `#FFFBEB`, border `#FDE68A`)
  - Conflict / Rejected / Locked / Fail: `#BE123C` (bg `#FFF1F2`, border `#FECDD3`)
  - Info / Delegated / Committee: `#1D4ED8` (bg `#EFF6FF`, border `#BFDBFE`)

### Dark Mode (Optional Toggle)
- **Canvas:** `#0B1120` · **Surface:** `#111827` · **Border:** `#1F2937` · **Primary Accent:** `#38BDF8` / `#60A5FA`

## 2. Typography & Information Density

- **UI / Headings:** `Plus Jakarta Sans` or `Inter`
- **Academic Identifiers & Data:** `JetBrains Mono` (`tabular-nums`) for Roll Numbers, Course Codes (`CS301`), Marks, Version Tags (`v2`), and Timestamps.
- **Hierarchy:** Page title `24px` SemiBold (`-0.02em`), section title `16px` SemiBold, body/table cell `14px` Regular with `44px–48px` row height.

## 3. Core Layout Shell & Role-Context Switcher

- **Left Collapsible Sidebar (`240px`):** Show only modules authorized for the active role context.
- **Top Utility Bar (`56px`):** Breadcrumb navigation, Global Command Palette (`Ctrl+K`), **Role-Context Switcher** (for dual-hatted users like `HoD — CSE` + `Faculty — CS301` plus a `"Delegated Authority Active"` badge when applicable), Notification Bell, and Profile Menu.

## 4. Signature Interactive Workflows

1. **Login Portal:** Clean split-screen institutional portal with a lightweight glassmorphic NITT identity panel on the left and a fast login form on the right.
2. **Visual Approval Pipeline Stepper:** Horizontal animated workflow track (`Draft → Submitted → HoD Approved → Dean Published`) showing actor, timestamp, and lock badge.
3. **Interactive Timetable Grid:** Weekly matrix (`Mon–Sat` × time slots) with live pulsing rose conflict highlights and a side-drawer conflict resolver.
4. **Keyboard-Friendly Marks Entry Grid:** Spreadsheet-like Tab/Enter navigation with real-time validation (`0 <= marks <= maxMarks`), draft auto-save indicator, and unmistakable Locked banner.
5. **Versioned Material Timeline Drawer:** Right-side drawer showing version history (`v3`, `v2`, `v1`), change notes, publish toggle, and authenticated download.
6. **Ph.D. & Project Milestone Trackers:** Horizontal progress bars (`Enrolled → First-Semester Evaluation → Comprehensive Viva`) with committee chips.
7. **Scoped Audit Log Explorer:** Filterable table with expandable Before → After JSON diff viewer.

## 5. UX Guardrails

- Crisp empty states, skeleton loaders, and toast feedback on every action.
- Confirmation modals for irreversible actions (publishing marks, locking assessments, withdrawing timetables, revoking roles) noting that the action is recorded in the audit log.
- Full desktop productivity for grids + mobile-first cards for Students.