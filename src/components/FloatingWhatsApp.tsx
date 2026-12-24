import React, { useEffect, useState } from 'react';
import { companyData } from '@/data/company';
import { WhatsAppIcon } from './WhatsAppIcon';

export const FloatingWhatsApp: React.FC = () => {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setIsMounted(true), 50);
    return () => window.clearTimeout(timer);
  }, []);

  const whatsappUrl = `https://wa.me/${companyData.contact.whatsapp}?text=${encodeURIComponent(
    'Hello TMR AI Car Care, I would like to book an appointment or enquire about your detailing services.'
  )}`;

  return (
    <>
      <style>{`
        @media (prefers-reduced-motion: no-preference) {
          @keyframes tmrLiquidFloat {
            0%, 100% {
              transform: translateY(0px);
            }
            50% {
              transform: translateY(-8px);
            }
          }

          @keyframes tmrOrangePulseWave {
            0% {
              transform: scale(0.96);
              opacity: 0.5;
            }
            50% {
              transform: scale(1.2);
              opacity: 0;
            }
            100% {
              transform: scale(1.2);
              opacity: 0;
            }
          }

          .animate-tmr-liquid-float {
            animation: tmrLiquidFloat 3.6s ease-in-out infinite;
          }

          .animate-tmr-orange-pulse {
            animation: tmrOrangePulseWave 3.6s cubic-bezier(0.2, 0.8, 0.4, 1) infinite;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .tmr-entrance {
            transition: none !important;
            transform: none !important;
            opacity: 1 !important;
          }
        }
      `}</style>

      <aside
        aria-label="Contact via WhatsApp"
        className={`tmr-wa-float fixed z-40 print:hidden select-none tmr-entrance bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-[calc(9.5rem+env(safe-area-inset-bottom,0px))] right-4 sm:right-6 transition-all duration-500 ease-out ${
          isMounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
        }`}
      >
        <div className="relative flex items-center justify-center group animate-tmr-liquid-float sm:right-1">
          {/* Ambient TMR Flame Orange Pulse Ring (compositor-only opacity + transform) */}
          <span
            className="hidden sm:block absolute -inset-2 rounded-full bg-[#FF4B00]/15 border border-[#FF4B00]/30 animate-tmr-orange-pulse pointer-events-none"
            aria-hidden="true"
          />

          {/* Main Floating Capsule Button */}
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Chat with TMR AI Car Care on WhatsApp"
            className="group/btn relative w-[54px] h-[86px] sm:w-[60px] sm:h-[94px] rounded-full bg-gradient-to-b from-[#242428]/85 via-[#121214]/90 to-[#08080a]/95 backdrop-blur-xl border border-white/25 hover:border-[#FF4B00]/80 shadow-[0_14px_34px_rgba(0,0,0,0.6),0_0_24px_rgba(255,75,0,0.28),0_0_14px_rgba(37,211,102,0.2),inset_0_1px_1px_rgba(255,255,255,0.35)] flex items-center justify-center hover:scale-[1.06] active:scale-[0.96] transition-transform duration-300 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF4B00] focus-visible:ring-offset-2 focus-visible:ring-offset-black cursor-pointer overflow-hidden"
          >
            <span
              className="absolute top-0 inset-x-0 h-1/2 rounded-t-full bg-gradient-to-b from-white/30 via-white/5 to-transparent pointer-events-none"
              aria-hidden="true"
            />
            <span
              className="absolute bottom-0 inset-x-0 h-1/3 rounded-b-full bg-gradient-to-t from-[#FF4B00]/25 to-transparent pointer-events-none"
              aria-hidden="true"
            />
            <div className="relative z-10 flex items-center justify-center drop-shadow-[0_0_12px_rgba(37,211,102,0.65)] group-hover/btn:drop-shadow-[0_0_18px_rgba(37,211,102,0.9)] transition-all duration-300">
              <WhatsAppIcon
                variant="brand"
                className="w-8 h-8 sm:w-9 sm:h-9 transition-transform duration-300 group-hover/btn:scale-110"
              />
            </div>
          </a>
        </div>
      </aside>
    </>
  );
};
