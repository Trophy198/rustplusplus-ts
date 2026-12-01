import { translationCommand } from '../handlers/translation';

export const name = 'tr';
export const execute = translationCommand(name);
