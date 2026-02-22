import { Globe, Monitor, Brain, Clock, MessageSquare, BarChart3 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const FEATURES = [
  {
    icon: Globe,
    name: 'Web Search',
    description: 'Your bot can search the internet for real-time information',
  },
  {
    icon: Monitor,
    name: 'Browser',
    description: 'Navigate websites, read pages, and extract data',
  },
  {
    icon: Brain,
    name: 'Memory',
    description: 'Remembers past conversations and user preferences',
  },
  {
    icon: Clock,
    name: 'Scheduled Tasks',
    description: 'Automate actions on a schedule — daily reports, reminders, etc.',
  },
  {
    icon: MessageSquare,
    name: 'Custom Instructions',
    description: 'Shape behavior with bot instructions, personality, and business context',
  },
  {
    icon: BarChart3,
    name: 'Analytics',
    description: 'Track messages, users, sessions, and costs in real time',
  },
];

export function FeaturesCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">What your bot can do</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {FEATURES.map(({ icon: Icon, name, description }) => (
            <div
              key={name}
              className="flex items-start gap-2.5 rounded-md border border-border p-3"
            >
              <Icon className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-medium leading-none">{name}</p>
                <p className="text-xs text-muted-foreground mt-1">{description}</p>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
