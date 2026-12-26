import { nativeSendDetailsAction, screenMenuActionsFromItems } from '../../blue_modules/menuActions';

it('registers visible shared menu items with their original IDs and state', () => {
  const onPress = jest.fn();
  const { handlers, states } = screenMenuActionsFromItems(
    [[
      { id: 'AddRecipient', text: 'Add', disabled: true },
      { id: 'allow_rbf', text: 'RBF', menuState: true },
      { id: 'send_max', text: 'Max', hidden: true },
      { id: 'unknown', text: 'Unknown' },
    ]],
    onPress,
    nativeSendDetailsAction,
  );
  expect(Object.keys(handlers)).toEqual(['add_recipient', 'allow_rbf']);
  expect(states).toEqual({ add_recipient: { disabled: true }, allow_rbf: { disabled: false, checked: true } });
  handlers.add_recipient!();
  expect(onPress).toHaveBeenCalledWith('AddRecipient');
});
