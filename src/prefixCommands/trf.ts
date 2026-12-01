import { translationCommand } from '../handlers/translation';

export const name = 'trf';
export const execute = translationCommand(name);
