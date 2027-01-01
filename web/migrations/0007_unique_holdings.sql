CREATE UNIQUE INDEX investment_holdings_instrument
 ON investment_holdings(owner, symbol, exchange, currency);
