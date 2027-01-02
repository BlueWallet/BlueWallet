import { createAppStateBreadcrumbRecorder } from '../../blue_modules/appStateBreadcrumbs';

it('records supported lifecycle transitions once and ignores unavailable states', () => {
  const record = jest.fn();
  const handleState = createAppStateBreadcrumbRecorder(record);
  handleState(null);
  handleState('unknown');
  handleState('active');
  handleState('active');
  handleState('inactive');
  handleState('background');
  handleState('background');
  handleState('active');
  expect(record.mock.calls).toEqual([['active'], ['inactive'], ['background'], ['active']]);
});
