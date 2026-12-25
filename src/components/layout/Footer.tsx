import React from 'react';
import { ArrowUp, ArrowRight } from 'lucide-react';
import logoPng from '../../assets/images/erasebg-teklozy.webp';
import { siteNavigate } from '../../lib/siteNavigation';

interface FooterProps {
  onBackToTop?: () => void;
  onNavigateToLevel?: (levelId: number) => void;
  onOpenTeam?: () => void;
  onOpenLogin?: () => void;
  onOpenContact?: () => void;
  onNavigateHome?: () => void;
  onOpenOpportunities?: () => void;
  onOpenEvents?: () => void;
  onOpenClubs?: () => void;
  brandName?: string;
  /**
   * Call-to-action band at the top of the footer.
   * 'business' is used on the AI-as-a-Service home page; every other view keeps 'default'.
   */
  ctaVariant?: 'default' | 'business';
}

/**
 * Dark-Themed Flagship Footer
 * Combines the centered CTA + clean multi-column layout of the first footer
 * reference (Nexera) with the monumental edge-to-edge brand wordmark & floor
 * glow of the second footer reference (Flowtrix), translated into Teklozy's
 * dark midnight obsidian + cerulean/cyan palette.
 */
export const Footer: React.FC<FooterProps> = ({
  onBackToTop,
  onNavigateToLevel,
  onOpenTeam,
  onOpenLogin,
  onOpenContact,
  onOpenOpportunities,
  onOpenEvents,
  onOpenClubs,
  brandName = 'Teklozy',
  ctaVariant = 'default',
}) => {
  const handleScrollTop = (e: React.MouseEvent) => {
    e.preventDefault();
    if (onBackToTop) {
      onBackToTop();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleContactClick = () => {
    if (onOpenContact) {
      onOpenContact();
    } else {
      window.location.href = 'mailto:teklozy@gmail.com';
    }
  };

  const goCareerLevels = () => siteNavigate({ view: 'career-levels' });
  const goSuccessStories = () => siteNavigate({ view: 'career-levels', anchor: 'achievements' });
  const goLevelFaq = () => {
    if (onNavigateToLevel) onNavigateToLevel(10);
    else siteNavigate({ view: 'career-levels', anchor: 'level-10' });
  };
  const goServices = () => siteNavigate({ view: 'home', section: 'services' });
  const goTeam = () => {
    if (onOpenTeam) onOpenTeam();
    else window.location.hash = '#team';
  };

  const linkClass =
    'text-left text-[#94A3B8] transition-colors duration-150 hover:text-white cursor-pointer';
  const columnClass = 'space-y-3';
  const listClass = 'space-y-2.5 text-[14px] font-normal text-[#94A3B8]';
  const headingClass = 'text-[13px] font-semibold text-white';

  return (
    <footer className="aiaas-footer-dark relative overflow-hidden border-t border-white/10 text-[#F1F5F9] font-manrope pt-20 sm:pt-24 pb-8 select-none tk-footer">
      <div className="relative z-10 mx-auto max-w-7xl px-5 sm:px-8 lg:px-10">
        {/* Centered CTA Band (airy open Nexera spacing, exact dark theme preserved) */}
        {ctaVariant === 'business' ? (
          <div className="mx-auto max-w-2xl pb-16 text-center sm:pb-24">
            <h2 className="font-serif text-[34px] font-medium leading-[1.08] tracking-[-0.025em] text-white sm:text-[46px] lg:text-[52px]">
              Tell us what slows your team down.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-[16px] leading-[1.6] text-[#94A3B8] sm:text-[17px]">
              We&rsquo;ll tell you honestly whether AI can fix it.
            </p>
            <div className="mt-7 flex flex-col items-stretch justify-center gap-2.5 sm:mt-8 sm:flex-row sm:items-center sm:gap-3">
              <button
                type="button"
                onClick={handleContactClick}
                className="group aiaas-btn inline-flex min-h-[48px] w-full sm:w-auto shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-white px-7 font-manrope text-sm font-semibold text-[#0A0D12] hover:bg-[#EBF5FC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16C4F0]"
              >
                Book a call <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={goServices}
                className="group aiaas-btn inline-flex min-h-[48px] w-full sm:w-auto shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-6 font-manrope text-sm font-semibold text-white hover:border-white/30 hover:bg-white/[0.09] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16C4F0]"
              >
                See live agents
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl pb-16 text-center sm:pb-20">
            <h3 className="font-serif text-[34px] font-medium leading-[1.08] tracking-[-0.025em] text-white sm:text-[46px]">
              Your future starts with one step.
            </h3>
            <p className="mx-auto mt-4 max-w-xl text-[16px] leading-[1.6] text-[#94A3B8] sm:text-[17px]">
              Build skills, gain practical experience and move forward with confidence.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => (onOpenLogin ? onOpenLogin() : onNavigateToLevel?.(1))}
                className="group aiaas-btn inline-flex min-h-[48px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#0084D4] px-7 text-sm font-semibold text-white hover:bg-[#006CB0] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16C4F0]"
              >
                Start Your Journey <ArrowRight className="aiaas-arrow-shift h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Open Nexera Layout: Brand Far Left, Wide Gap, 4 Evenly Spaced Columns Right */}
        <div className="flex flex-col gap-12 pb-14 lg:flex-row lg:items-start lg:justify-between lg:gap-24 sm:pb-16">
          <div className="space-y-4 lg:max-w-[260px] shrink-0">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-white/12 bg-white/[0.06] p-1.5">
                <img
                  decoding="async"
                  src={logoPng}
                  alt="Teklozy Emblem"
                  className="h-full w-full object-contain"
                />
              </div>
              <span className="font-display text-xl font-semibold tracking-[-0.015em] text-white">
                {brandName}
              </span>
            </div>

            <p className="font-manrope text-[14px] leading-[1.6] text-[#94A3B8]">
              Teklozy builds AI agents, enterprise products and digital growth systems for businesses.
            </p>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleContactClick}
                className="group aiaas-btn inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full border border-white/14 bg-white/[0.05] px-4 text-[13px] font-semibold text-white hover:border-[#16C4F0]/50 hover:bg-white/[0.1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16C4F0]"
              >
                <span>Get In Touch</span>
                <ArrowRight className="aiaas-arrow-shift h-3.5 w-3.5 text-[#16C4F0]" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="tk-footer-links grid grid-cols-2 gap-x-10 gap-y-10 sm:grid-cols-4 sm:gap-x-12 lg:gap-x-16 xl:gap-x-20">
            <div className={columnClass}>
              <h4 className={headingClass}>Services</h4>
              <ul className={listClass}>
                <li><button type="button" onClick={goServices} className={linkClass}>AI as a Service</button></li>
                <li><button type="button" onClick={goServices} className={linkClass}>Enterprise Products</button></li>
                <li><button type="button" onClick={goServices} className={linkClass}>Digital Marketing</button></li>
              </ul>
            </div>

            <div className={columnClass}>
              <h4 className={headingClass}>Learning</h4>
              <ul className={listClass}>
                <li><button type="button" onClick={goCareerLevels} className={linkClass}>TekOne</button></li>
                <li><button type="button" onClick={() => onOpenEvents?.()} className={linkClass}>Events & Programs</button></li>
                <li><button type="button" onClick={() => onOpenClubs?.()} className={linkClass}>Student Clubs</button></li>
                <li><button type="button" onClick={goSuccessStories} className={linkClass}>Success Stories</button></li>
                <li><button type="button" onClick={goLevelFaq} className={linkClass}>Student FAQs</button></li>
              </ul>
            </div>

            <div className={columnClass}>
              <h4 className={headingClass}>Company</h4>
              <ul className={listClass}>
                <li><button type="button" onClick={goTeam} className={linkClass}>Our Team</button></li>
                <li><button type="button" onClick={() => onOpenOpportunities?.()} className={linkClass}>Career Opportunities</button></li>
                <li><button type="button" onClick={handleContactClick} className={linkClass}>Contact Us</button></li>
              </ul>
            </div>

            <div className={columnClass}>
              <h4 className={headingClass}>Connect</h4>
              <ul className={listClass}>
                <li>
                  <a
                    href="mailto:teklozy@gmail.com"
                    className="group inline-flex items-center gap-1.5 text-[#94A3B8] transition-colors duration-150 hover:text-white"
                  >
                    <span>Email</span>
                    <span className="text-xs text-[#64748B] group-hover:text-[#16C4F0]">↗</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://instagram.com/teklozy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 text-[#94A3B8] transition-colors duration-150 hover:text-white"
                  >
                    <span>Instagram</span>
                    <span className="text-xs text-[#64748B] group-hover:text-[#16C4F0]">↗</span>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.linkedin.com/company/teklozyofficial/home/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group inline-flex items-center gap-1.5 text-[#94A3B8] transition-colors duration-150 hover:text-white"
                  >
                    <span>LinkedIn</span>
                    <span className="text-xs text-[#64748B] group-hover:text-[#16C4F0]">↗</span>
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Copyright Bar (single crisp rule matching Nexera reference) */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-white/10 pt-6 pb-4 text-[13px] font-normal text-[#94A3B8]">
          <p>© {new Date().getFullYear()} {brandName}. All rights reserved.</p>
          <button
            type="button"
            onClick={handleScrollTop}
            className="aiaas-btn inline-flex min-h-[38px] items-center gap-2 rounded-full border border-white/12 bg-white/[0.06] px-4 text-[13px] font-medium text-[#E2E8F0] hover:border-[#16C4F0]/40 hover:bg-white/[0.12] hover:text-white cursor-pointer"
            aria-label="Back to top"
          >
            <span>Back to top</span>
            <ArrowUp className="h-3.5 w-3.5 text-[#16C4F0]" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Monumental Brand Wordmark Close (real logo matched to cap-height) */}
        <div className="relative overflow-hidden pt-5 pb-3 sm:pt-8 sm:pb-4 text-center" aria-hidden="true">
          <div className="aiaas-footer-wordmark inline-flex items-center justify-center gap-[0.18em] font-manrope font-extrabold select-none">
            <span className="flex h-[0.82em] w-[0.82em] shrink-0 items-start justify-center overflow-hidden">
              <img
                decoding="async"
                src={logoPng}
                alt=""
                className="h-[150%] w-full object-contain"
              />
            </span>
            <span>{brandName}</span>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
