import React, { useState } from 'react';
import { Link } from 'wouter';
import { X } from 'lucide-react';
import { useAuth } from '../lib/authContext';

export function Footer() {
  const { user, apiFetch } = useAuth();
  const [supportOpen, setSupportOpen] = useState(false);
  const [cookieOpen, setCookieOpen] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(true);
  const [cookieSaved, setCookieSaved] = useState(false);

  const [email, setEmail] = useState(user?.email || '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState<string | null>(null);

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setTicketFeedback(null);
    try {
      await apiFetch('/api/support', {
        method: 'POST',
        body: JSON.stringify({ email: email || user?.email, subject, message }),
      });
      setTicketFeedback('Your support request has been logged. Our team will respond via email.');
      setSubject('');
      setMessage('');
    } catch (err) {
      setTicketFeedback(err instanceof Error ? err.message : 'Unable to send support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCookies = async () => {
    if (user) {
      try {
        await apiFetch('/api/account/profile', {
          method: 'PUT',
          body: JSON.stringify({ analyticsConsent }),
        });
      } catch {
        // Persist local preference regardless
      }
    }
    try {
      window.localStorage.setItem('cm_cookie_prefs', JSON.stringify({ analyticsConsent, savedAt: Date.now() }));
    } catch {
      // Ignore storage restrictions
    }
    setCookieSaved(true);
    setTimeout(() => {
      setCookieSaved(false);
      setCookieOpen(false);
    }, 900);
  };

  return (
    <footer className="bg-slate-50 border-t border-slate-200 mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-10">
          <div className="md:col-span-1">
            <div className="flex items-center gap-2 text-slate-900 font-display font-bold text-base">
              <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
                <rect width="32" height="32" rx="7" fill="#1D4ED8" />
                <path
                  d="M9 16a7 7 0 0 1 12.1-4.8M23 16a7 7 0 0 1-12.1 4.8"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <circle cx="16" cy="16" r="2.5" fill="#FFFFFF" />
              </svg>
              <span>CogniMetric</span>
            </div>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              Structured international cognitive assessments, transparent psychometric scoring, and
              QR-verifiable digital certificates.
            </p>
            <p className="mt-4 text-xs text-slate-500">
              CogniMetric Assessment Services Ltd.
            </p>
          </div>

          <div>
            <h4 className="font-display font-semibold text-sm text-slate-900">Platform</h4>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li><Link href="/test" className="hover:text-blue-700">Take IQ Assessment</Link></li>
              <li><Link href="/verify" className="hover:text-blue-700">Verify a Certificate</Link></li>
              <li><Link href="/pricing" className="hover:text-blue-700">Pricing & Membership</Link></li>
              <li><Link href="/brain-training" className="hover:text-blue-700">Brain Training</Link></li>
              <li><Link href="/dashboard" className="hover:text-blue-700">User Dashboard</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="font-display font-semibold text-sm text-slate-900">Legal & Compliance</h4>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li><Link href="/legal/privacy" className="hover:text-blue-700">Privacy Policy</Link></li>
              <li><Link href="/legal/terms" className="hover:text-blue-700">Terms & Conditions</Link></li>
              <li><Link href="/legal/subscription" className="hover:text-blue-700">Subscription Terms</Link></li>
              <li><Link href="/legal/cancellation" className="hover:text-blue-700">Cancellation Policy</Link></li>
              <li><Link href="/legal/refund" className="hover:text-blue-700">Refund Policy</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="font-display font-semibold text-sm text-slate-900">Trust & Support</h4>
            <ul className="mt-3 space-y-2.5 text-sm text-slate-600">
              <li><Link href="/legal/disclaimer" className="hover:text-blue-700">Assessment Disclaimer</Link></li>
              <li><Link href="/legal/cookies" className="hover:text-blue-700">Cookie Policy</Link></li>
              <li>
                <button
                  type="button"
                  onClick={() => setCookieOpen(true)}
                  className="hover:text-blue-700 cursor-pointer"
                >
                  Cookie Preferences
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setSupportOpen(true)}
                  className="hover:text-blue-700 cursor-pointer"
                >
                  Contact Support
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <p>
            © {new Date().getFullYear()} CogniMetric Assessment Services Ltd. All rights reserved.
            Designed for adults 18+.
          </p>
          <p className="max-w-lg sm:text-right">
            Online assessments are for structured personal insight and do not constitute clinical
            psychological diagnosis or academic accreditation.
          </p>
        </div>
      </div>

      {/* Support Modal */}
      {supportOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-slate-900">Contact Support</h3>
              <button
                type="button"
                onClick={() => setSupportOpen(false)}
                aria-label="Close support dialog"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Questions about billing, certificates, or privacy requests? Submit a ticket below.
            </p>
            <form onSubmit={handleSupportSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email || user?.email || ''}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  placeholder="you@example.com"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Subject</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  placeholder="Certificate inquiry or billing question"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Message</label>
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                  placeholder="Describe how we can assist you..."
                />
              </div>
              {ticketFeedback && (
                <p className="text-xs text-blue-700 bg-blue-50 border border-blue-100 rounded-lg p-2.5">
                  {ticketFeedback}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupportOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
                >
                  {submitting ? 'Sending...' : 'Submit Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cookie Preferences Modal */}
      {cookieOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-slate-900">Cookie & Consent Settings</h3>
              <button
                type="button"
                onClick={() => setCookieOpen(false)}
                aria-label="Close cookie preferences"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4 text-sm">
              <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
                <div>
                  <div className="font-medium text-slate-900">Strictly Necessary</div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Required for assessment session persistence and security. Always enabled.
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Required</span>
              </div>
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <div>
                  <div className="font-medium text-slate-900">Product Quality Analytics</div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Helps improve item difficulty calibration and page reliability.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={analyticsConsent}
                  onChange={(e) => setAnalyticsConsent(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-blue-700"
                />
              </label>
            </div>
            {cookieSaved && (
              <p className="mt-3 text-xs text-emerald-700 font-medium">Preferences saved.</p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCookieOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveCookies}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
              >
                Save Preferences
              </button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
}
