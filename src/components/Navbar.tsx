import React, { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../lib/authContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const [location, navigate] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleAnchor = (sectionId: string) => {
    setMobileOpen(false);
    if (location !== '/') {
      navigate('/');
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <Link
          href="/"
          className="flex items-center gap-2.5 text-slate-900 font-display font-bold text-lg tracking-tight whitespace-nowrap shrink-0"
        >
          <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1D4ED8" />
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
        </Link>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => handleAnchor('how-it-works')}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            How It Works
          </button>
          <Link
            href="/test"
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              location === '/test' ? 'text-blue-700 font-semibold' : ''
            }`}
          >
            IQ Test
          </Link>
          <Link
            href="/verify"
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              location.startsWith('/verify') ? 'text-blue-700 font-semibold' : ''
            }`}
          >
            Certificate
          </Link>
          <Link
            href="/pricing"
            className={`hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 ${
              location === '/pricing' ? 'text-blue-700 font-semibold' : ''
            }`}
          >
            Pricing
          </Link>
          <button
            type="button"
            onClick={() => handleAnchor('faq')}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            FAQ
          </button>
        </nav>

        {/* Zone 3: Right Top Actions (Login + Start IQ Test) */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <>
              {user.isAdmin && (
                <Link
                  href="/admin"
                  className={`hidden sm:inline-flex items-center justify-center px-3 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    location === '/admin'
                      ? 'text-blue-700 bg-blue-50'
                      : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  Admin
                </Link>
              )}
              <Link
                href="/dashboard"
                className={`hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  location === '/dashboard'
                    ? 'border-blue-700 text-blue-700 bg-blue-50'
                    : 'border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                Dashboard
              </Link>
            </>
          ) : (
            <Link
              href="/login"
              className={`hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                location === '/login'
                  ? 'border-blue-700 text-blue-700 bg-blue-50'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              Login
            </Link>
          )}
          <Link
            href="/test"
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Start IQ Test
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="lg:hidden p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2">
          <button
            type="button"
            onClick={() => handleAnchor('how-it-works')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            How It Works
          </button>
          <Link
            href="/test"
            onClick={() => setMobileOpen(false)}
            className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            IQ Test
          </Link>
          <Link
            href="/verify"
            onClick={() => setMobileOpen(false)}
            className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            Verify Certificate
          </Link>
          <Link
            href="/pricing"
            onClick={() => setMobileOpen(false)}
            className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            Pricing
          </Link>
          <button
            type="button"
            onClick={() => handleAnchor('faq')}
            className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            FAQ
          </button>
          {user ? (
            <>
              <Link
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
              >
                Dashboard
              </Link>
              <Link
                href="/brain-training"
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
              >
                Brain Training
              </Link>
              {user.isAdmin && (
                <Link
                  href="/admin"
                  onClick={() => setMobileOpen(false)}
                  className="block px-3 py-2.5 text-sm font-medium text-blue-700 hover:bg-blue-50 rounded-lg"
                >
                  Admin Panel
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  logout();
                }}
                className="block w-full text-left px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 rounded-lg"
              >
                Sign Out
              </button>
            </>
          ) : (
            <Link
              href="/login"
              onClick={() => setMobileOpen(false)}
              className="block px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
            >
              Login / Create Account
            </Link>
          )}
          <div className="pt-2">
            <Link
              href="/test"
              onClick={() => setMobileOpen(false)}
              className="block w-full text-center px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              Start IQ Test
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
