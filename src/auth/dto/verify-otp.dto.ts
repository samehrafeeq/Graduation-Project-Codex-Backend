import { IsNotEmpty, IsString, IsNumber } from 'class-validator';

export class VerifyOtpDto {
  @IsNotEmpty({ message: 'معرف المستخدم مطلوب' })
  @IsNumber()
  userId: number;

  @IsNotEmpty({ message: 'رمز التحقق مطلوب' })
  @IsString()
  code: string;
}
