# NexusHR – Human Resource Management System

A modern, responsive Human Resource Management System (HRMS) designed to simplify employee management, attendance tracking, leave management, and payroll operations.

## Technology Stack

- React.js
- TypeScript
- Vite
- Tailwind CSS
- Supabase
- PostgreSQL

## Core Modules

- Employee and HR Admin authentication
- Role-Based Access Control (RBAC)
- Two-Factor Authentication (2FA)
- Employee directory management
- Attendance check-in and check-out
- Employee leave application
- HR leave approval and rejection
- Leave balance management
- Email notifications
- Payroll management
- Payslip generation

## Project Setup

### 1. Clone the repository

```bash
git clone https://github.com/MalathiThangarajan/HRapplication.git
cd HRapplication
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_publishable_or_anon_key
```

Never commit actual credentials or secret keys.

### 4. Start the development server

```bash
npm run dev
```

## Development

This project uses Vite for fast development and React with TypeScript.

## Project Status

Under development. Supabase database integration, authentication, HR workflows, and additional modules are being implemented.

## License

All rights reserved.
