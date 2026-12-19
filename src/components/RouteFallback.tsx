import React from 'react';

/**
 * Restrained route chunk loading backdrop rendered strictly inside RootLayout's `<Outlet />`
 * so the Navbar and Footer shell stay permanently mounted without blank full-page flashes.
 */
export const RouteFallback: React.FC = () => {
  return (
    <div
      role="status"
      aria-label="Loading view"
      className="min-h-[100svh] w-full bg-[#050505] relative"
    >
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 h-[2px] z-[1200] bg-gradient-to-r from-[#FF4B00] via-[#FF8A00] to-[#FF4B00] animate-pulse"
      />
    </div>
  );
};
