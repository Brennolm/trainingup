import { Navigate, type RouteObject } from 'react-router'
import { GuestOnly, RequireAuth, RequireVerified } from './features/auth/guards'
import { AdminLayout } from './layouts/AdminLayout'
import { AppLayout } from './layouts/AppLayout'
import { AdminAlertsPage } from './pages/admin/AdminAlertsPage'
import { AdminExercisesPage } from './pages/admin/AdminExercisesPage'
import { AdminFoodsPage } from './pages/admin/AdminFoodsPage'
import { AdminMealTemplatesPage } from './pages/admin/AdminMealTemplatesPage'
import { AdminMeasurementTypesPage } from './pages/admin/AdminMeasurementTypesPage'
import { AdminMetricsPage } from './pages/admin/AdminMetricsPage'
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage'
import { AdminUsersPage } from './pages/admin/AdminUsersPage'
import { AdminWorkoutTemplatesPage } from './pages/admin/AdminWorkoutTemplatesPage'
import { RootLayout } from './layouts/RootLayout'
import { ConsentsPage } from './pages/app/ConsentsPage'
import { DietManualPlanPage } from './pages/app/DietManualPlanPage'
import { DietPage } from './pages/app/DietPage'
import { MyFoodsPage } from './pages/app/MyFoodsPage'
import {
  DietPlanDetailPage,
  DietPlansPage,
  WorkoutPlanDetailPage,
  WorkoutPlansPage,
} from './pages/app/PlanHistoryPages'
import { MyDataPage, MyDataSectionPage } from './pages/app/MyDataPage'
import { ProfilePage } from './pages/app/ProfilePage'
import { ProgressPage } from './pages/app/ProgressPage'
import { QuestionnairePage } from './pages/app/QuestionnairePage'
import { TodayPage } from './pages/app/TodayPage'
import { WorkoutPage } from './pages/app/WorkoutPage'
import { ManualPlanPage } from './pages/app/ManualPlanPage'
import { SessionPage } from './pages/app/SessionPage'
import { CompleteSignUpPage } from './pages/auth/CompleteSignUpPage'
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage'
import { SignInPage } from './pages/auth/SignInPage'
import { SignUpPage } from './pages/auth/SignUpPage'
import { TwoFactorChallengePage } from './pages/auth/TwoFactorChallengePage'
import { VerifyEmailPage } from './pages/auth/VerifyEmailPage'
import { DesignSystemRoute } from './pages/DesignSystemRoute'
import { LandingPage } from './pages/landing/LandingPage'
import { LegalPage } from './pages/legal/LegalPage'
import { ROUTES } from './routes'

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      { path: ROUTES.home, element: <LandingPage /> },

      // Signed-out only
      {
        element: <GuestOnly />,
        children: [
          { path: ROUTES.signIn, element: <SignInPage /> },
          { path: ROUTES.twoFactor, element: <TwoFactorChallengePage /> },
          { path: ROUTES.signUp, element: <SignUpPage /> },
          { path: ROUTES.forgotPassword, element: <ForgotPasswordPage /> },
          { path: ROUTES.completeSignUp, element: <CompleteSignUpPage /> },
        ],
      },
      { path: ROUTES.resetPassword, element: <ResetPasswordPage /> },

      // Signed in
      {
        element: <RequireAuth />,
        children: [
          { path: ROUTES.verifyEmail, element: <VerifyEmailPage /> },
          {
            element: <RequireVerified />,
            children: [
              {
                element: <AppLayout />,
                children: [
                  { path: ROUTES.today, element: <TodayPage /> },
                  { path: ROUTES.workout, element: <WorkoutPage /> },
                  { path: ROUTES.manualPlan, element: <ManualPlanPage /> },
                  { path: ROUTES.workoutPlans, element: <WorkoutPlansPage /> },
                  { path: ROUTES.workoutPlanDetail, element: <WorkoutPlanDetailPage /> },
                  { path: ROUTES.diet, element: <DietPage /> },
                  { path: ROUTES.dietManual, element: <DietManualPlanPage /> },
                  { path: ROUTES.myFoods, element: <MyFoodsPage /> },
                  { path: ROUTES.dietPlans, element: <DietPlansPage /> },
                  { path: ROUTES.dietPlanDetail, element: <DietPlanDetailPage /> },
                  { path: ROUTES.progress, element: <ProgressPage /> },
                  { path: ROUTES.profile, element: <ProfilePage /> },
                  { path: ROUTES.consents, element: <ConsentsPage /> },
                  { path: ROUTES.questionnaire, element: <QuestionnairePage /> },
                  { path: ROUTES.myData, element: <MyDataPage /> },
                  { path: ROUTES.myDataSection, element: <MyDataSectionPage /> },
                ],
              },
              // Active session: full screen, no navigation (SPEC 6.4).
              { path: ROUTES.session, element: <SessionPage /> },
              {
                element: <AdminLayout />,
                children: [
                  { path: ROUTES.admin, element: <AdminMetricsPage /> },
                  { path: ROUTES.adminUsers, element: <AdminUsersPage /> },
                  { path: ROUTES.adminAlerts, element: <AdminAlertsPage /> },
                  { path: ROUTES.adminExercises, element: <AdminExercisesPage /> },
                  { path: ROUTES.adminTemplates, element: <AdminWorkoutTemplatesPage /> },
                  { path: ROUTES.adminMeasurements, element: <AdminMeasurementTypesPage /> },
                  { path: ROUTES.adminFoods, element: <AdminFoodsPage /> },
                  { path: ROUTES.adminMealTemplates, element: <AdminMealTemplatesPage /> },
                  { path: ROUTES.adminSettings, element: <AdminSettingsPage /> },
                ],
              },
            ],
          },
        ],
      },

      // Legal documents (texts: locales/pt-BR.json → legalDocs).
      { path: ROUTES.terms, element: <LegalPage doc="terms" /> },
      { path: ROUTES.privacy, element: <LegalPage doc="privacy" /> },
      { path: ROUTES.cookies, element: <LegalPage doc="cookies" /> },
      { path: '/design/*', element: <DesignSystemRoute /> },
      { path: '*', element: <Navigate to={ROUTES.home} replace /> },
    ],
  },
]
