use anchor_lang::prelude::*;
use anchor_lang::system_program::{self, Transfer};

// Replace this with your deployed Devnet Program ID (Solana Playground updates it automatically)
declare_id!("11111111111111111111111111111111");

#[program]
pub mod hedgeperp_perps {
    use super::*;

    /// Seed the protocol vault PDA with Devnet SOL so winning traders can be paid out.
    pub fn fund_vault(ctx: Context<FundVault>, lamports: u64) -> Result<()> {
        require!(lamports > 0, PerpError::InvalidAmount);
        let cpi_ctx = CpiContext::new(
            ctx.accounts.system_program.key(),
            Transfer {
                from: ctx.accounts.funder.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
            },
        );
        system_program::transfer(cpi_ctx, lamports)?;
        Ok(())
    }

    /// Open a leveraged perpetual position and lock SOL margin into the vault PDA.
    pub fn open_position(
        ctx: Context<OpenPosition>,
        position_id: u64,
        asset_code: u8,
        side: u8,
        leverage: u8,
        collateral_lamports: u64,
        entry_price_e6: u64,
    ) -> Result<()> {
        require!(leverage >= 1 && leverage <= 50, PerpError::InvalidLeverage);
        require!(collateral_lamports >= 1_000_000, PerpError::InvalidAmount); // >= 0.001 SOL
        require!(entry_price_e6 > 0, PerpError::InvalidPrice);
        require!(side <= 1, PerpError::InvalidSide);

        // Transfer user margin collateral into the vault PDA
        let cpi_ctx = CpiContext::new(
            ctx.accounts.system_program.key(),
            Transfer {
                from: ctx.accounts.owner.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
            },
        );
        system_program::transfer(cpi_ctx, collateral_lamports)?;

        let pos = &mut ctx.accounts.position;
        pos.owner = ctx.accounts.owner.key();
        pos.position_id = position_id;
        pos.asset_code = asset_code;
        pos.side = side;
        pos.leverage = leverage;
        pos.collateral_lamports = collateral_lamports;
        pos.entry_price_e6 = entry_price_e6;
        pos.is_open = true;
        pos.bump = ctx.bumps.position;

        Ok(())
    }

    /// Close an open perpetual position and settle collateral +/- leveraged PnL from the vault PDA.
    pub fn close_position(ctx: Context<ClosePosition>, exit_price_e6: u64) -> Result<()> {
        require!(exit_price_e6 > 0, PerpError::InvalidPrice);
        let pos = &mut ctx.accounts.position;
        require!(pos.is_open, PerpError::PositionAlreadyClosed);

        let entry = pos.entry_price_e6 as i128;
        let exit = exit_price_e6 as i128;
        let raw_delta = if pos.side == 0 {
            exit - entry // LONG
        } else {
            entry - exit // SHORT
        };

        let collateral = pos.collateral_lamports as i128;
        let lev = pos.leverage as i128;
        let pnl = (collateral * lev * raw_delta) / entry;
        let desired_payout = (collateral + pnl).max(0) as u64;

        // Keep minimum rent-exempt buffer in vault PDA
        let vault_lamports = ctx.accounts.vault.lamports();
        let rent_floor: u64 = 1_000_000;
        let available = vault_lamports.saturating_sub(rent_floor);
        let payout = desired_payout.min(available);

        pos.is_open = false;

        if payout > 0 {
            let vault_bump = ctx.bumps.vault;
            let signer_seeds: &[&[&[u8]]] = &[&[b"vault", &[vault_bump]]];
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.system_program.key(),
                Transfer {
                    from: ctx.accounts.vault.to_account_info(),
                    to: ctx.accounts.owner.to_account_info(),
                },
                signer_seeds,
            );
            system_program::transfer(cpi_ctx, payout)?;
        }

        Ok(())
    }
}

#[derive(Accounts)]
pub struct FundVault<'info> {
    #[account(mut)]
    pub funder: Signer<'info>,
    /// CHECK: Program-owned SOL vault PDA
    #[account(mut, seeds = [b"vault"], bump)]
    pub vault: SystemAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(position_id: u64)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// CHECK: Program-owned SOL vault PDA
    #[account(mut, seeds = [b"vault"], bump)]
    pub vault: SystemAccount<'info>,
    #[account(
        init,
        payer = owner,
        space = 8 + PerpPosition::INIT_SPACE,
        seeds = [b"position", owner.key().as_ref(), &position_id.to_le_bytes()],
        bump
    )]
    pub position: Account<'info, PerpPosition>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    /// CHECK: Program-owned SOL vault PDA
    #[account(mut, seeds = [b"vault"], bump)]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        has_one = owner,
        seeds = [b"position", owner.key().as_ref(), &position.position_id.to_le_bytes()],
        bump = position.bump
    )]
    pub position: Account<'info, PerpPosition>,
    pub system_program: Program<'info, System>,
}

#[account]
#[derive(InitSpace)]
pub struct PerpPosition {
    pub owner: Pubkey,
    pub position_id: u64,
    pub asset_code: u8,
    pub side: u8,
    pub leverage: u8,
    pub collateral_lamports: u64,
    pub entry_price_e6: u64,
    pub is_open: bool,
    pub bump: u8,
}

#[error_code]
pub enum PerpError {
    #[msg("Invalid leverage (must be 1..=50)")]
    InvalidLeverage,
    #[msg("Invalid collateral or fund amount")]
    InvalidAmount,
    #[msg("Invalid price")]
    InvalidPrice,
    #[msg("Invalid side (0 = LONG, 1 = SHORT)")]
    InvalidSide,
    #[msg("Position is already closed")]
    PositionAlreadyClosed,
}
