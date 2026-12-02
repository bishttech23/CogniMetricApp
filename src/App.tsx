import React, { useEffect } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import { AuthProvider } from './lib/authContext';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { TestPage } from './pages/TestPage';
import { ResultsPage } from './pages/ResultsPage';
import { VerifyPage } from './pages/VerifyPage';
import { LoginPage } from './pages/LoginPage';
import { PricingCheckoutPage } from './pages/PricingCheckoutPage';
import { DashboardPage } from './pages/DashboardPage';
import { BrainTrainingPage } from './pages/BrainTrainingPage';
import { AdminPage } from './pages/AdminPage';
import { LegalPage } from './pages/LegalPage';

function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <ScrollToTop />
      <div className="min-h-screen flex flex-col bg-white text-slate-900">
        <Navbar />
        <main className="flex-1">
          <Switch>
            <Route path="/" component={HomePage} />
            <Route path="/test" component={TestPage} />
            <Route path="/results/:sessionToken" component={ResultsPage} />
            <Route path="/verify" component={VerifyPage} />
            <Route path="/verify/:certId" component={VerifyPage} />
            <Route path="/login" component={LoginPage} />
            <Route path="/pricing" component={PricingCheckoutPage} />
            <Route path="/checkout" component={PricingCheckoutPage} />
            <Route path="/dashboard" component={DashboardPage} />
            <Route path="/brain-training" component={BrainTrainingPage} />
            <Route path="/admin" component={AdminPage} />
            <Route path="/legal/:slug" component={LegalPage} />
            <Route>
              <div className="max-w-xl mx-auto px-4 py-24 text-center">
                <h1 className="font-display font-bold text-3xl text-slate-900">Page Not Found</h1>
                <p className="mt-2 text-sm text-slate-600">
                  The requested page does not exist on CogniMetric.
                </p>
                <Link
                  href="/"
                  className="mt-6 inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  Return to Homepage
                </Link>
              </div>
            </Route>
          </Switch>
        </main>
        <Footer />
      </div>
    </AuthProvider>
  );
}
