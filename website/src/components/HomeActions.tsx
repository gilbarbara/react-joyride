'use client';

import { Button, Link } from '@heroui/react';

export default function HomeActions() {
  return (
    <div className="flex gap-4">
      <Button as={Link} color="primary" href="/docs/getting-started" size="lg">
        Get Started
      </Button>
      <Button as={Link} color="primary" href="/demos" size="lg" variant="bordered">
        View Demos
      </Button>
    </div>
  );
}
