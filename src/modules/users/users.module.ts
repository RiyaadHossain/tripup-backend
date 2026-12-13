import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { MemberPerformanceService } from './member-performance.service';
import { UserActivityModule } from 'src/modules/user-activity/user-activity.module';

@Module({
  imports: [AuthModule, UserActivityModule],
  controllers: [UsersController],
  providers: [UsersService, MemberPerformanceService],
  exports: [UsersService],
})
export class UsersModule {}

