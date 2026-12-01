// SPDX-License-Identifier: GPL-3.0-only
//! Rules for standard 50-card Hanabi. The fixed memory layout avoids an allocator
//! and makes the exact same rules available to the DOM and ranking workers.
#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

const SEATS: usize = 0;
const ACTOR: usize = 1;
const CLUES: usize = 2;
const FUSES: usize = 3;
const LAST: usize = 4;
const DECK_LEN: usize = 5;
const STACKS: usize = 6;
const HAND_LENS: usize = 11;
const HANDS: usize = 16;
const DECK: usize = 41;
const ACTIONS: usize = 96;
const BUFFER_SIZE: usize = 256;
const NO_COUNTDOWN: u8 = 255;
const PLAY: u8 = 0;
const DISCARD: u8 = 1;
const COLOUR: u8 = 2;
const RANK: u8 = 3;
type Wire = [u8; BUFFER_SIZE];
static mut WIRE: Wire = [0; BUFFER_SIZE];

#[no_mangle]
pub extern "C" fn engine_buffer() -> *mut u8 {
    core::ptr::addr_of_mut!(WIRE).cast()
}

#[no_mangle]
pub extern "C" fn engine_playable(card: u32, stack_height: u32) -> bool {
    card < 25 && card % 5 == stack_height
}

#[no_mangle]
pub extern "C" fn engine_score(
    fuses: u32,
    red: u32,
    yellow: u32,
    green: u32,
    blue: u32,
    white: u32,
) -> u32 {
    if fuses == 0 {
        0
    } else {
        red + yellow + green + blue + white
    }
}

#[no_mangle]
pub extern "C" fn engine_over(
    fuses: u32,
    last: i32,
    red: u32,
    yellow: u32,
    green: u32,
    blue: u32,
    white: u32,
) -> bool {
    fuses == 0 || last == 0 || engine_score(fuses, red, yellow, green, blue, white) == 25
}

fn valid(board: &Wire) -> bool {
    let seats = board[SEATS] as usize;
    let deck_len = board[DECK_LEN] as usize;
    (2..=5).contains(&seats)
        && (board[ACTOR] as usize) < seats
        && board[CLUES] <= 8
        && board[FUSES] <= 3
        && (board[LAST] == NO_COUNTDOWN || board[LAST] as usize <= seats)
        && deck_len <= 50
        && board[STACKS..STACKS + 5].iter().all(|&v| v <= 5)
        && board[DECK..DECK + deck_len].iter().all(|&v| v < 25)
        && (0..seats).all(|p| {
            let len = board[HAND_LENS + p] as usize;
            len <= 5
                && board[HANDS + p * 5..HANDS + p * 5 + len]
                    .iter()
                    .all(|&c| c < 25)
        })
}

fn over(board: &Wire) -> bool {
    board[FUSES] == 0 || board[LAST] == 0 || board[STACKS..STACKS + 5].iter().all(|&h| h == 5)
}

fn legal(board: &Wire, kind: u8, value: u8, target: u8) -> bool {
    let actor = board[ACTOR] as usize;
    match kind {
        PLAY | DISCARD => {
            target == NO_COUNTDOWN
                && value < board[HAND_LENS + actor]
                && (kind == PLAY || board[CLUES] < 8)
        }
        COLOUR | RANK => {
            let seat = target as usize;
            if board[CLUES] == 0 || seat == actor || seat >= board[SEATS] as usize {
                return false;
            }
            let start = HANDS + 5 * seat;
            board[start..start + board[HAND_LENS + seat] as usize]
                .iter()
                .any(|&c| {
                    if kind == COLOUR {
                        c / 5 == value
                    } else {
                        c % 5 + 1 == value
                    }
                })
        }
        _ => false,
    }
}

fn list(board: &mut Wire) -> usize {
    let mut count = 0;
    let mut add = |board: &mut Wire, kind: u8, value: u8, target: u8| {
        let i = ACTIONS + count * 3;
        board[i..i + 3].copy_from_slice(&[kind, value, target]);
        count += 1;
    };
    let actor = board[ACTOR] as usize;
    for slot in 0..board[HAND_LENS + actor] {
        add(board, PLAY, slot, NO_COUNTDOWN);
        if board[CLUES] < 8 {
            add(board, DISCARD, slot, NO_COUNTDOWN);
        }
    }
    if board[CLUES] > 0 {
        for seat in 0..board[SEATS] as usize {
            if seat == actor {
                continue;
            }
            for kind in [COLOUR, RANK] {
                let mut seen = 0u8;
                for i in 0..board[HAND_LENS + seat] as usize {
                    let c = board[HANDS + 5 * seat + i];
                    let v = if kind == COLOUR { c / 5 } else { c % 5 + 1 };
                    if seen & (1 << v) == 0 {
                        add(board, kind, v, seat as u8);
                        seen |= 1 << v;
                    }
                }
            }
        }
    }
    count
}

fn apply(board: &mut Wire, kind: u8, value: u8, target: u8) -> bool {
    if !valid(board) || over(board) || !legal(board, kind, value, target) {
        return false;
    }
    let initial_last = board[LAST];
    let actor = board[ACTOR] as usize;
    if kind == COLOUR || kind == RANK {
        board[CLUES] -= 1;
    } else {
        let len = board[HAND_LENS + actor] as usize;
        let start = HANDS + 5 * actor;
        let at = start + value as usize;
        let card = board[at];
        board.copy_within(at + 1..start + len, at);
        if kind == DISCARD {
            board[CLUES] += 1;
        } else {
            let stack = STACKS + (card / 5) as usize;
            if engine_playable(card as u32, board[stack] as u32) {
                board[stack] += 1;
                if board[stack] == 5 {
                    board[CLUES] = (board[CLUES] + 1).min(8);
                }
            } else {
                board[FUSES] -= 1;
            }
        }
        let deck_len = board[DECK_LEN] as usize;
        if deck_len != 0 {
            board[start + len - 1] = board[DECK];
            board.copy_within(DECK + 1..DECK + deck_len, DECK);
            board[DECK_LEN] -= 1;
            if deck_len == 1 {
                board[LAST] = board[SEATS];
            }
        } else {
            board[HAND_LENS + actor] -= 1;
        }
    }
    if initial_last != NO_COUNTDOWN {
        board[LAST] -= 1;
    }
    board[ACTOR] = (board[ACTOR] + 1) % board[SEATS];
    true
}

// The engine is instantiated separately per JS thread. Its scratch bytes are
// borrowed only for the duration of one synchronous call, without host callbacks.
#[no_mangle]
pub extern "C" fn engine_moves() -> i32 {
    let board = unsafe { &mut *core::ptr::addr_of_mut!(WIRE) };
    if !valid(board) {
        return -1;
    }
    if over(board) {
        return 0;
    }
    list(board) as i32
}

#[no_mangle]
pub extern "C" fn engine_next(kind: u32, value: u32, target: u32) -> bool {
    if kind > 3 || value > 255 || target > 255 {
        return false;
    }
    let board = unsafe { &mut *core::ptr::addr_of_mut!(WIRE) };
    apply(board, kind as u8, value as u8, target as u8)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn board() -> Wire {
        let mut b = [0; BUFFER_SIZE];
        b[SEATS] = 2;
        b[CLUES] = 7;
        b[FUSES] = 3;
        b[LAST] = 255;
        b[HAND_LENS] = 2;
        b[HAND_LENS + 1] = 2;
        b[HANDS..HANDS + 2].copy_from_slice(&[4, 10]);
        b[HANDS + 5..HANDS + 7].copy_from_slice(&[1, 12]);
        b[DECK_LEN] = 1;
        b[DECK] = 9;
        b
    }
    #[test]
    fn omitted_illegal_clue_keeps_state_unchanged() {
        let mut b = board();
        let before = b;
        assert!(!apply(&mut b, RANK, 5, 1));
        assert!(!apply(&mut b, RANK, 2, 0));
        assert_eq!(before, b);
        assert!(apply(&mut b, RANK, 2, 1));
        assert_eq!(b[CLUES], 6);
    }
    #[test]
    fn fifth_awards_token_and_final_draw_grants_every_player_a_turn() {
        let mut b = board();
        b[STACKS] = 4;
        assert!(apply(&mut b, PLAY, 0, 255));
        assert_eq!(b[STACKS], 5);
        assert_eq!(b[CLUES], 8);
        assert_eq!(b[LAST], 2);
        assert_eq!(&b[HANDS..HANDS + 2], &[10, 9]);
        assert!(!apply(&mut b, DISCARD, 0, 255));
        assert!(apply(&mut b, COLOUR, 2, 0));
        assert!(apply(&mut b, DISCARD, 1, 255));
        assert!(over(&b));
        assert!(!apply(&mut b, PLAY, 0, 255));
    }
    #[test]
    fn third_missed_play_ends_game_with_zero() {
        let mut b = board();
        b[FUSES] = 1;
        assert!(apply(&mut b, PLAY, 0, 255));
        assert!(over(&b));
        assert_eq!(engine_score(0, 1, 2, 3, 4, 5), 0)
    }
}
