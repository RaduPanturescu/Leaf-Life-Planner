use std::{
    collections::HashMap,
    net::IpAddr,
    sync::Mutex,
    time::{Duration, Instant},
};

pub struct RateLimiter {
    requests: Mutex<HashMap<IpAddr, (Instant, usize)>>,
    limit: usize,
}

impl RateLimiter {
    pub fn new(limit: usize) -> Self {
        Self {
            requests: Mutex::new(HashMap::new()),
            limit,
        }
    }

    pub fn allow(&self, ip: IpAddr) -> bool {
        let mut requests = self.requests.lock().expect("rate limiter lock poisoned");
        let now = Instant::now();
        requests.retain(|_, (start, _)| now.duration_since(*start) < Duration::from_secs(60));
        let entry = requests.entry(ip).or_insert((now, 0));
        if entry.1 >= self.limit {
            return false;
        }
        entry.1 += 1;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_each_address() {
        let limiter = RateLimiter::new(1);
        assert!(limiter.allow("127.0.0.1".parse().unwrap()));
        assert!(!limiter.allow("127.0.0.1".parse().unwrap()));
        assert!(limiter.allow("127.0.0.2".parse().unwrap()));
    }
}
