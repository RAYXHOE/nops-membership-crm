import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";

// Public pages
import Home from "./pages/Home";
import Register from "./pages/Register";
import RegisterSuccess from "./pages/RegisterSuccess";
import Rejoin from "./pages/Rejoin";
import MyPage from "./pages/MyPage";

// Admin pages
import AdminDashboard from "./pages/admin/Dashboard";
import AdminMembers from "./pages/admin/Members";
import AdminMemberDetail from "./pages/admin/MemberDetail";
import AdminCoupons from "./pages/admin/Coupons";
import AdminAnalytics from "./pages/admin/Analytics";
import AdminUsers from "./pages/admin/Users";
import AdminBranches from "./pages/admin/Branches";
import AdminAlimtalkLogs from "./pages/admin/AlimtalkLogs";
import AdminInquiries from "./pages/admin/Inquiries";
import AdminCheckin from "./pages/admin/Checkin";
import AdminPoints from "./pages/admin/Points";

function Router() {
  return (
    <Switch>
      {/* Public */}
      <Route path="/" component={Home} />
      <Route path="/register" component={Register} />
      <Route path="/register/success" component={RegisterSuccess} />
      <Route path="/mypage" component={MyPage} />
      <Route path="/rejoin" component={Rejoin} />

      {/* Admin */}
      <Route path="/admin" component={AdminDashboard} />
      <Route path="/admin/members" component={AdminMembers} />
      <Route path="/admin/members/:id" component={AdminMemberDetail} />
      <Route path="/admin/coupons" component={AdminCoupons} />
      <Route path="/admin/analytics" component={AdminAnalytics} />
      <Route path="/admin/points" component={AdminPoints} />
      <Route path="/admin/alimtalk" component={AdminAlimtalkLogs} />
      <Route path="/admin/checkin" component={AdminCheckin} />
      <Route path="/admin/inquiries" component={AdminInquiries} />
      <Route path="/admin/branches" component={AdminBranches} />
      <Route path="/admin/users" component={AdminUsers} />

      <Route path="/404" component={NotFound} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <Toaster position="top-right" richColors />
          <Router />
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
