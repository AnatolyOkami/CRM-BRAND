import { type ReactNode } from "react";

export const MobileContent = ({ children }: { children: ReactNode }) => (
  <main
    className="max-w-screen-xl mx-auto px-4 min-h-screen overflow-y-auto"
    style={{
      // below the fixed top bar and above the fixed tab bar, both with the safe areas of the phone
      paddingTop: "calc(4rem + env(safe-area-inset-top))",
      paddingBottom: "calc(6rem + env(safe-area-inset-bottom))",
    }}
    id="main-content"
  >
    {children}
  </main>
);
