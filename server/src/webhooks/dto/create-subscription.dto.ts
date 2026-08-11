import { ArrayNotEmpty, IsArray, IsIn, IsUrl } from 'class-validator';
import { EventType } from '../../events/payment-events.constants';

const VALID_EVENTS = Object.values(EventType);

export class CreateSubscriptionDto {
  @IsUrl({ require_tld: false }) // require_tld:false so http://localhost:xxxx works for local testing
  url: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsIn(VALID_EVENTS, { each: true })
  events: string[];
}
