import type { CSSProperties } from "react";
import {
  CircleCheck,
  Info,
  Loader2,
  OctagonX,
  TriangleAlert,
} from "lucide-react";
import { Toaster as Sonner, type ToasterProps } from "sonner";

// shadcn/ui Sonner wrapper, adapted to HIVE's existing dark theme.
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      closeButton
      duration={5000}
      visibleToasts={3}
      offset={24}
      mobileOffset={16}
      icons={{
        success: <CircleCheck size={16} />,
        info: <Info size={16} />,
        warning: <TriangleAlert size={16} />,
        error: <OctagonX size={16} />,
        loading: <Loader2 size={16} className="transaction-toast-spinner" />,
      }}
      style={
        {
          "--normal-bg": "#202019",
          "--normal-text": "#f0eddc",
          "--normal-border": "#665a2a",
          "--border-radius": "10px",
        } as CSSProperties
      }
      {...props}
    />
  );
}
