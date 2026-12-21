// @vitest-environment jsdom
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import EmptyView from './EmptyView';

// The root view tests cover each screen's buttons.
describe('EmptyView', () => {
  test('explains a folder without properties and how to define them', () => {
    render(<EmptyView message="empty-tree" onOpenFolder={vi.fn()} />);
    expect(screen.getByText('No properties found.')).toBeTruthy();
    expect(screen.getByText('To get started, define properties using either:')).toBeTruthy();
    expect(screen.getByText('Plinth: Define properties using the Universal Annotation Language in Haskell files.')).toBeTruthy();
    expect(screen.getByText('Lean: Define properties directly in Lean files.')).toBeTruthy();
  });
});
