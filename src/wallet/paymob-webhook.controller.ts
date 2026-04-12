import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import { WalletService } from './wallet.service';

@Controller('wallet/topup/paymob')
export class PaymobWebhookController {
  constructor(private readonly walletService: WalletService) {}

  @Post('webhook')
  @HttpCode(200)
  async handleWebhook(
    @Body() payload: any,
    @Headers('x-paymob-signature') signature?: string,
  ) {
    return this.walletService.handlePaymobWebhook(payload, signature);
  }
}
