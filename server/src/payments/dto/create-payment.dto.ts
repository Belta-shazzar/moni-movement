import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUppercase,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { CardDto } from './card.dto';

export class CreatePaymentDto {
  /** Integer minor units (cents) - never a float. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount!: number;

  @IsString()
  @Length(3, 3)
  @IsUppercase()
  currency!: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  merchantReference?: string;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string;

  @ValidateNested()
  @Type(() => CardDto)
  card!: CardDto;
}
