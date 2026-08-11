import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { isValidLuhn } from '../utils/pci.util';

@ValidatorConstraint({ name: 'isLuhnValid', async: false })
export class IsLuhnValidConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isValidLuhn(value);
  }

  defaultMessage(): string {
    return 'card number failed the Luhn checksum - check for typos';
  }
}

export function IsLuhnValid(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsLuhnValidConstraint,
    });
  };
}
