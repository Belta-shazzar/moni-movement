import { Type } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';
import { IsLuhnValid } from '../../common/validators/luhn.validator';

/**
 * This shape only ever exists in memory for the duration of one request. It is
 * never persisted as-is - see PaymentsService.initiate() and common/utils/pci.util.ts.
 */
export class CardDto {
  @IsString()
  @Length(12, 19)
  @IsLuhnValid()
  number!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  expiryMonth!: number;

  @Type(() => Number)
  @IsInt()
  @Min(new Date().getFullYear())
  expiryYear!: number;

  @IsString()
  @Length(3, 4)
  cvv!: string;

  @IsString()
  @Length(1, 128)
  holderName!: string;
}
