'use client';

import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { MILA_INSTRUCTION_MAX } from './limits';
import { MilaAvatar } from './mila-avatar';

/**
 * Asking Mila for something on a page ("Stel teams en shiften voor", "Bekijk mijn begroting",
 * "Maak promotieplan"): her face and what she will do, an optional instruction, and the button
 * that sends it. `extra` goes above the instruction (warnings, the budget she works with).
 * `replaces` says a new request replaces the proposals still open. Close the dialog when the
 * request went through: that clears the instruction, while closing it by hand keeps what was typed.
 */
export function MilaAskDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  help,
  replaces = false,
  extra,
  submitLabel,
  asking,
  onAsk,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  /** The instruction's label, saying it is optional. */
  label?: ReactNode;
  placeholder?: string;
  help?: ReactNode;
  replaces?: boolean;
  extra?: ReactNode;
  /** The submit button's text, which may depend on whether an instruction was given. */
  submitLabel: ReactNode | ((hasInstruction: boolean) => ReactNode);
  asking: boolean;
  onAsk: (instruction: string) => void;
}) {
  const t = useTranslations();
  const id = useId();
  const [instruction, setInstruction] = useState('');
  const [asked, setAsked] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open && asked) {
      setAsked(false);
      setInstruction('');
    }
  }
  const close = (next: boolean) => {
    if (!next) setAsked(false);
    onOpenChange(next);
  };
  const hasInstruction = instruction.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="md">
        <DialogHeader className="flex-row items-center gap-3">
          <MilaAvatar />
          <div className="flex flex-col gap-1">
            <DialogTitle className="text-mila-ink">{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAsked(true);
            onAsk(instruction);
          }}
        >
          {extra}
          <div className="flex flex-col gap-2">
            <label htmlFor={id} className="text-sm font-bold">
              {label ?? t('mila.common.askLabel')}
            </label>
            <Textarea
              id={id}
              rows={3}
              maxLength={MILA_INSTRUCTION_MAX}
              value={instruction}
              placeholder={placeholder}
              onChange={(event) => setInstruction(event.target.value)}
              disabled={asking}
            />
            {help && <p className="text-xs text-muted-foreground">{help}</p>}
          </div>
          {replaces && <p className="text-xs text-muted-foreground">{t('mila.common.replaces')}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="mila" disabled={asking}>
              <Sparkles aria-hidden />
              {typeof submitLabel === 'function' ? submitLabel(hasInstruction) : submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
