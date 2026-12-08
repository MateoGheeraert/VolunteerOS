'use client';

import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * One line to tell Mila something or answer her, with a send button. Sends on Enter; empty text
 * is not sent. The placeholder doubles as the field's label.
 */
export function MilaInput({
  value,
  onValueChange,
  onSend,
  placeholder,
  sendLabel,
  disabled = false,
  maxLength,
  className,
  inputClassName,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSend: (text: string) => void;
  placeholder: string;
  sendLabel: string;
  disabled?: boolean;
  maxLength?: number | undefined;
  className?: string;
  inputClassName?: string;
}) {
  const empty = value.trim().length === 0;
  return (
    <form
      className={cn('flex w-full gap-2', className)}
      onSubmit={(event) => {
        event.preventDefault();
        if (!empty) onSend(value);
      }}
    >
      <Input
        value={value}
        maxLength={maxLength}
        onChange={(event) => onValueChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        disabled={disabled}
        className={inputClassName}
      />
      <Button
        type="submit"
        size="icon"
        variant="mila"
        disabled={disabled || empty}
        aria-label={sendLabel}
      >
        <Send aria-hidden />
      </Button>
    </form>
  );
}
