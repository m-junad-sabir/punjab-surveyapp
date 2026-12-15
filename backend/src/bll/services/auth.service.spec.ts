import { BadRequestException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { User } from '../../dal/entities/user.entity';
import { AuthService } from './auth.service';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
}));

describe('AuthService.changePassword', () => {
  const user = {
    id: 'user-1',
    password_hash: 'old-hash',
    must_change_password: true,
    token_version: 4,
  } as User;
  const userRepo = {
    findOne: jest.fn(),
    update: jest.fn(),
  };
  let service: AuthService;

  beforeEach(() => {
    jest.clearAllMocks();
    userRepo.findOne.mockResolvedValue(user);
    userRepo.update.mockResolvedValue({ affected: 1 });
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    (bcrypt.hash as jest.Mock).mockResolvedValue('new-hash');
    service = new AuthService(
      userRepo as unknown as Repository<User>,
      {} as DataSource,
      {} as JwtService,
    );
  });

  it('rejects a wrong current password without updating the account', async () => {
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);

    await expect(service.changePassword('user-1', {
      current_password: 'wrong-password',
      new_password: 'new-password',
    })).rejects.toThrow(BadRequestException);
    expect(userRepo.update).not.toHaveBeenCalled();
  });

  it('validates password length and avoids bcrypt inputs over 72 UTF-8 bytes', async () => {
    await expect(service.changePassword('user-1', {
      current_password: 'current-password',
      new_password: 'short',
    })).rejects.toThrow('at least 8 characters');

    await expect(service.changePassword('user-1', {
      current_password: 'current-password',
      new_password: 'é'.repeat(37),
    })).rejects.toThrow('72 UTF-8 bytes');
    expect(userRepo.findOne).not.toHaveBeenCalled();
  });

  it('hashes the new password, clears the forced-change flag, and revokes existing tokens', async () => {
    await service.changePassword('user-1', {
      current_password: 'current-password',
      new_password: 'new-password',
    });

    expect(bcrypt.hash).toHaveBeenCalledWith('new-password', 10);
    expect(userRepo.update).toHaveBeenCalledWith('user-1', {
      password_hash: 'new-hash',
      must_change_password: false,
      token_version: 5,
    });
  });
});
