import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Dialog } from './Dialog';
import { ToastProvider, useToast } from './Toast';

function DialogHarness() {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Outside button
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Confirm action">
        <button type="button">First action</button>
        <button type="button">Last action</button>
      </Dialog>
    </div>
  );
}

function ToastHarness() {
  const { pushToast } = useToast();
  return (
    <button type="button" onClick={() => pushToast('Saved changes', 'success')}>
      Notify
    </button>
  );
}

describe('Dialog and Toast accessibility', () => {
  it('traps focus inside Dialog and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<DialogHarness />);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const closeBtn = screen.getByRole('button', { name: 'Close dialog' });
    const firstBtn = screen.getByRole('button', { name: 'First action' });
    const lastBtn = screen.getByRole('button', { name: 'Last action' });

    expect(closeBtn).toHaveFocus();
    await user.tab();
    expect(firstBtn).toHaveFocus();
    await user.tab();
    expect(lastBtn).toHaveFocus();
    await user.tab();
    // Wraps back to first focusable element inside the dialog.
    expect(closeBtn).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders toast messages inside an aria-live polite region', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastHarness />
      </ToastProvider>,
    );

    const liveRegion = document.querySelector('[aria-live="polite"]');
    expect(liveRegion).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Notify' }));
    expect(liveRegion).toHaveTextContent('Saved changes');
  });
});
