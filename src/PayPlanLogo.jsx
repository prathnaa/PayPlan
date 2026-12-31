import React from "react";

/*
 * PAYPLAN - logo
 *
 * The mark is a calendar with a bold "P" on it: PayPlan plans every
 * subscription payment on your calendar.
 *
 *   <PayPlanMark />  the white mark only. It fills its box and takes the
 *                    text colour, so it sits inside the purple logo boxes
 *                    (.brand-icon, .auth-logo) or works as a faint watermark.
 *   public/favicon.svg is the full logo (purple square + mark) for the
 *   browser tab.
 */

export function PayPlanMark({ className = "logo-mark", title }) {
  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="5.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="12" y="16" width="40" height="36" rx="10" />
      <path d="M23 10.5 V19.5 M41 10.5 V19.5" />
      <path d="M26.5 45 V26.5 H34 A6.75 6.75 0 0 1 34 40 H26.5" />
    </svg>
  );
}

export default PayPlanMark;
