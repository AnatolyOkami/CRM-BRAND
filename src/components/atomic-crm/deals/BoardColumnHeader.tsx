import type { ReactNode } from "react";

/**
 * The head of every column of the board: a title with the number of cards and one line under it (the amount,
 * a warning). The head has the same height in every column, so the first cards of all columns start on one line.
 */
export const BoardColumnHeader = ({
  label,
  count,
  subtitle,
  note,
}: {
  label: string;
  count: ReactNode;
  subtitle?: ReactNode;
  note?: ReactNode;
}) => (
  <div className="flex h-16 shrink-0 flex-col items-center">
    <h3 className="text-base font-medium">
      {label}
      <span className="ml-2 text-sm font-normal text-muted-foreground">
        {count}
      </span>
    </h3>
    <p className="min-h-5 text-sm text-muted-foreground">{subtitle}</p>
    {note}
  </div>
);
